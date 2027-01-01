import type { VisaExtractionResult, VisaFieldKey, FieldResult } from "./types";
import { isCountryOrNationality } from "./parse-fields";

interface AiVisaPayload {
  fullName?: string;
  passportNumber?: string;
  nationality?: string;
  visaType?: string;
}

// ---- Multi-key rotation & cooldown for Gemini & Groq ----
// Supports GEMINI_API_KEYS=key1,key2,key3 (comma-separated) OR single GEMINI_API_KEY.
// Supports GROQ_API_KEYS=key1,key2,key3 (comma-separated) OR single GROQ_API_KEY.
// Round-robins through healthy keys, skips keys on temporary cooldown (429/503/timeout),
// and fails over to the next key automatically within the same scan.
let providerSlotIndex = 0;
const keyCooldownUntil = new Map<string, number>();

type ProviderSlot = { provider: "gemini" | "groq"; key: string };

function parseKeyList(multiEnv: string | undefined, singleEnv: string | undefined, fallbackEnv?: string): string[] {
  const multi = (multiEnv || "").trim();
  const single = (singleEnv || "").trim();
  const fallback = (fallbackEnv || "").trim();
  const combined = [multi, single, fallback].filter(Boolean).join(",");
  return [...new Set(combined.split(",").map((k) => k.trim()).filter(Boolean))];
}

/**
 * Interleaves Gemini and Groq keys (e.g. G1, Q1, G2, Q2) and rotates the starting slot
 * on every scan so an 8-visa batch uses each of 4 keys ~2 times instead of hammering one provider.
 */
function getRotatedProviderSlots(geminiKeys: string[], groqKeys: string[]): ProviderSlot[] {
  const interleaved: ProviderSlot[] = [];
  const maxLen = Math.max(geminiKeys.length, groqKeys.length);
  for (let i = 0; i < maxLen; i++) {
    if (i < geminiKeys.length) interleaved.push({ provider: "gemini", key: geminiKeys[i] });
    if (i < groqKeys.length) interleaved.push({ provider: "groq", key: groqKeys[i] });
  }
  if (interleaved.length === 0) return [];

  const start = providerSlotIndex % interleaved.length;
  providerSlotIndex++;
  const rotated = [...interleaved.slice(start), ...interleaved.slice(0, start)];

  const now = Date.now();
  const healthy = rotated.filter((s) => (keyCooldownUntil.get(s.key) ?? 0) <= now);
  const cooling = rotated.filter((s) => (keyCooldownUntil.get(s.key) ?? 0) > now);
  return [...healthy, ...cooling];
}

function markKeyCooldown(key: string, ms = 45000) {
  keyCooldownUntil.set(key, Date.now() + ms);
}

function getGeminiKeys(): string[] {
  return parseKeyList(
    process.env.GEMINI_API_KEYS,
    process.env.GEMINI_API_KEY,
    process.env.NEXT_PUBLIC_GEMINI_API_KEY
  );
}

function getGroqKeys(): string[] {
  return parseKeyList(
    process.env.GROQ_API_KEYS,
    process.env.GROQ_API_KEY,
    process.env.NEXT_PUBLIC_GROQ_API_KEY
  );
}

// Groq model for vision & text
const GROQ_MODEL = "qwen/qwen3.8-27b";
// Gemini models (supports native PDF + image vision)
const GEMINI_MODELS = ["gemini-3-flash-preview", "gemini-flash-latest"];

const EXTRACTION_PROMPT = `You are an expert immigration document and Saudi visa analyzer.
Analyze this visa, passport, Saudi Iqamah (Resident Identity / هوية مقيم / إقامة), or travel permit document (English, Arabic, or bilingual; digital PDF, scanned PDF, or photo).
If an MRZ (Machine Readable Zone, e.g. "1<KGZMAMATOV<<ONARVAI..." / "AC37873871KGZ...") is present at the bottom, cross-check the name, passport number, and 3-letter nationality code against the main fields.

Return a valid JSON object with exactly these 4 keys:

1. "fullName": The full personal name of the visa holder / passenger in English (e.g. "ONARVAI MAMATOV", "MOHAMMED KHALID AL-HARBI").
   - NEVER include label prefixes like "Name", "The Name", "thename", "Holder:", "Applicant:", "Beneficiary:", or "الاسم".
   - NEVER include titles like "MR", "MRS", "MS".
   - NEVER return a country, nationality, or issuing authority (like "Kyrgyzstan", "Saudi Digital Embassy", "Kingdom of Saudi Arabia").
   - If the personal traveler name is not on the document, set "".

2. "passportNumber": The passport number or primary travel document number (e.g. "AC3787387", "A12345678").
   - Must come from the "Passport No." / "رقم جواز السفر" field or the MRZ passport field.
   - IMPORTANT FOR IQAMAH: If the document is a Saudi Iqamah / Resident ID (إقامة / هوية مقيم / Muqeem) and has NO passport number, extract the 10-digit Iqamah / ID Number (رقم الإقامة / رقم الهوية, usually starting with 2 or 1) and put it in "passportNumber" (converted to Western digits 0-9).
   - NEVER return words from Place of Issue (like "DIGITAL" or "EMBASSY"), and NEVER return Visa No., Application No., or Border No. (only use Iqamah / ID number when there is no passport number).

3. "nationality": The traveler's nationality or country of citizenship in standard English (e.g. "Kyrgyzstan", "Saudi Arabia", "Pakistan", "India", "Egypt", "Indonesia", "United Kingdom", "Bangladesh", "Turkey", "Jordan", "Syria").
   - If written with Arabic/English combined (e.g. "Kyrgyzstan - قرغيزستان"), return only the clean English country name ("Kyrgyzstan").
   - If only in Arabic, translate to standard English country name.

4. "visaType": The visa type in clean English (e.g. "Umrah", "Tourism Visit", "Business Visit", "Work", "Family Visit", "Resident / Work").
   - If Umrah, return strictly "Umrah" with no trailing hyphens or entry types.
   - If the document is an Iqamah / Resident ID, return "Resident / Work".
   - Strip Arabic suffixes (e.g. "Tourism Visit - زيارة سياحة" -> "Tourism Visit").

If any field is missing or unreadable, set its value to "".`;

async function callGemini(
  geminiKeys: string[],
  mimeType: string,
  base64Data: string,
  prompt: string
): Promise<{ payload: AiVisaPayload | null; error: string }> {
  let lastError = "";
  for (const geminiKey of geminiKeys) {
    for (const model of GEMINI_MODELS) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 8500);

        const response = await fetch(url, {
          method: "POST",
          signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: prompt },
                  { inline_data: { mime_type: mimeType, data: base64Data } },
                ],
              },
            ],
            generationConfig: {
              response_mime_type: "application/json",
              temperature: 0.1,
            },
          }),
        });

        clearTimeout(timeout);

        if (response.ok) {
          const data = await response.json();
          const rawJsonText = data.candidates?.[0]?.content?.parts?.[0]?.text;
          if (rawJsonText) {
            const parsed = JSON.parse(rawJsonText);
            if (parsed && (parsed.fullName || parsed.passportNumber)) {
              return { payload: parsed, error: "" };
            }
          }
        } else {
          const errBody = await response.text().catch(() => response.statusText);
          lastError = `Gemini (${model}) HTTP ${response.status}: ${errBody.slice(0, 180)}`;
          console.warn("[ai-vision]", lastError);
          if (response.status === 429 || response.status === 403 || response.status === 401) {
            markKeyCooldown(geminiKey, 60000);
            break;
          }
        }
      } catch (err) {
        lastError = `Gemini (${model}): ${err instanceof Error ? err.message : String(err)}`;
        console.warn("[ai-vision]", lastError);
        markKeyCooldown(geminiKey, 20000);
      }
    }
  }
  return { payload: null, error: lastError };
}

async function callGroq(
  groqKeys: string[],
  content: Array<Record<string, unknown>> | string
): Promise<{ payload: AiVisaPayload | null; error: string }> {
  let lastError = "";
  for (const groqKey of groqKeys) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8500);

      const groqRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${groqKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: GROQ_MODEL,
          messages: [{ role: "user", content }],
          response_format: { type: "json_object" },
          temperature: 0.1,
          max_tokens: 400,
        }),
      });

      clearTimeout(timeout);

      if (groqRes.ok) {
        const data = await groqRes.json();
        const text = data.choices?.[0]?.message?.content;
        if (text) {
          const parsed = JSON.parse(text);
          if (parsed && (parsed.fullName || parsed.passportNumber)) {
            return { payload: parsed, error: "" };
          }
        }
        lastError = "Groq returned empty payload";
        continue;
      }

      const errBody = await groqRes.text().catch(() => groqRes.statusText);
      lastError = `Groq HTTP ${groqRes.status}: ${errBody.slice(0, 150)}`;
      console.warn("[ai-vision]", lastError);
      if (groqRes.status === 429 || groqRes.status === 403 || groqRes.status === 401) {
        markKeyCooldown(groqKey, 60000);
      }
    } catch (err) {
      lastError = `Groq: ${err instanceof Error ? err.message : String(err)}`;
      console.warn("[ai-vision]", lastError);
      markKeyCooldown(groqKey, 20000);
    }
  }
  return { payload: null, error: lastError };
}

export async function aiExtractVisa(input: {
  buffer: Uint8Array;
  mimeType?: string;
  fileName?: string;
  preExtractedImages?: Buffer[];
  extractedText?: string;
}): Promise<VisaExtractionResult | null> {
  // In unit test environment, bypass external network requests unless explicitly enabled
  if (process.env.NODE_ENV === "test" && !process.env.ENABLE_AI_IN_TESTS) {
    return null;
  }

  const geminiKeys = getGeminiKeys();
  const groqKeys = getGroqKeys();
  const slots = getRotatedProviderSlots(geminiKeys, groqKeys);

  if (slots.length === 0) return null;
  try {
    let mimeType = (input.mimeType || "").toLowerCase();
    let fileBuffer = Buffer.from(input.buffer);

    // Determine correct MIME type
    if (!mimeType || mimeType === "application/octet-stream") {
      const ext = (input.fileName?.split(".").pop() || "").toLowerCase();
      if (ext === "pdf") mimeType = "application/pdf";
      else if (ext === "jpg" || ext === "jpeg") mimeType = "image/jpeg";
      else if (ext === "webp") mimeType = "image/webp";
      else mimeType = "image/png";
    }

    // If caller already extracted PDF images, use the first one directly
    if (input.preExtractedImages && input.preExtractedImages.length > 0) {
      fileBuffer = Buffer.from(input.preExtractedImages[0]) as Buffer<ArrayBuffer>;
      mimeType = "image/png";
    }

    // Compress images to lightweight JPEG for fast upload
    if (mimeType.startsWith("image/")) {
      try {
        const sharp = (await import("sharp")).default;
        fileBuffer = await sharp(fileBuffer)
          .rotate()
          .flatten({ background: "#ffffff" })
          .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
          .jpeg({ quality: 85 })
          .toBuffer();
        mimeType = "image/jpeg";
      } catch {
        // Continue with original buffer if sharp fails
      }
    }

    const base64Data = fileBuffer.toString("base64");
    let payload: AiVisaPayload | null = null;
    let lastError = "";

    const canGroqHandlePdf = Boolean(input.extractedText?.trim());
    const groqTextPrompt = canGroqHandlePdf
      ? `${EXTRACTION_PROMPT}\n\nHere is the raw text extracted from the PDF:\n---\n${input.extractedText!.slice(0, 6000)}\n---`
      : "";

    for (const slot of slots) {
      if (slot.provider === "gemini") {
        const res = await callGemini([slot.key], mimeType, base64Data, EXTRACTION_PROMPT);
        if (res.payload && (res.payload.fullName || res.payload.passportNumber)) {
          payload = res.payload;
          break;
        }
        lastError = res.error || lastError;
      } else if (slot.provider === "groq") {
        if (mimeType === "application/pdf" && canGroqHandlePdf) {
          const res = await callGroq([slot.key], groqTextPrompt);
          if (res.payload && (res.payload.fullName || res.payload.passportNumber)) {
            payload = res.payload;
            break;
          }
          lastError = res.error || lastError;
        } else if (mimeType.startsWith("image/")) {
          const res = await callGroq([slot.key], [
            { type: "text", text: EXTRACTION_PROMPT },
            { type: "image_url", image_url: { url: `data:${mimeType};base64,${base64Data}` } },
          ]);
          if (res.payload && (res.payload.fullName || res.payload.passportNumber)) {
            payload = res.payload;
            break;
          }
          lastError = res.error || lastError;
        }
      }
    }

    if (!payload || (!payload.fullName && !payload.passportNumber)) {
      console.warn("[ai-vision] all providers failed. Last error:", lastError);
      return null;
    }

    // Clean any accidental "the" or "thename" prefixes from AI output
    let fullName = (payload.fullName || "").trim();
    fullName = fullName
      .replace(/^(?:the\s*name|thename|the|name)\b\s*[:.\-]?\s*/gi, "")
      .replace(/\s+\bthe\b$/gi, "")
      .replace(/^[-–—|:;,\s]+|[-–—|:;,\s]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();

    let passportNumber = (payload.passportNumber || "")
      .trim()
      .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
      .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
      .toUpperCase();
    passportNumber = passportNumber.replace(/[^A-Z0-9-]/g, "");

    let nationality = (payload.nationality || "").trim()
      .replace(/\s*[-–—]\s*[\u0600-\u06FF\s]+$/g, "")
      .replace(/^[\u0600-\u06FF\s]+\s*[-–—]\s*/g, "")
      .trim();
    let visaType = (payload.visaType || "").trim();

    // Invalidate fullName if it was accidentally assigned a country or matches nationality
    if (
      isCountryOrNationality(fullName) ||
      (nationality && fullName.toLowerCase() === nationality.toLowerCase())
    ) {
      fullName = "";
    }

    // Standardize visaType and strip unwanted agency / office suffixes
    const lowerVisa = visaType.toLowerCase();
    if (lowerVisa.includes("umrah") || lowerVisa.includes("عمرة")) {
      visaType = "Umrah";
    } else if (lowerVisa.includes("hajj") || lowerVisa.includes("حج")) {
      visaType = "Hajj";
    } else if (lowerVisa.includes("touris") || lowerVisa.includes("سياح")) {
      visaType = "Tourism Visit";
    } else if (lowerVisa.includes("family") || lowerVisa.includes("عائلي")) {
      visaType = "Family Visit";
    } else if (lowerVisa.includes("business") || lowerVisa.includes("عمل") || lowerVisa.includes("تجاري")) {
      visaType = "Business Visit";
    } else if (lowerVisa.includes("transit") || lowerVisa.includes("مرور")) {
      visaType = "Transit";
    } else if (
      lowerVisa.includes("iqama") ||
      lowerVisa.includes("residen") ||
      lowerVisa.includes("muqeem") ||
      lowerVisa.includes("إقامة") ||
      lowerVisa.includes("اقامة") ||
      lowerVisa.includes("مقيم")
    ) {
      visaType = "Resident / Work";
    } else {
      visaType = visaType.split(/\b(?:office|company|agency|sponsor|journey)\b/i)[0].trim();
    }

    const fields: Record<VisaFieldKey, FieldResult> = {
      fullName: {
        value: fullName,
        status: fullName ? "ok" : "missing",
        labeled: Boolean(fullName),
      },
      passportNumber: {
        value: passportNumber,
        status: passportNumber ? "ok" : "missing",
        labeled: Boolean(passportNumber),
      },
      nationality: {
        value: nationality,
        status: nationality ? "ok" : "missing",
        labeled: Boolean(nationality),
      },
      visaType: {
        value: visaType,
        status: visaType ? "ok" : "missing",
        labeled: Boolean(visaType),
      },
    };

    const warnings: string[] = [];
    if (!fullName) warnings.push("Full name was not extracted.");
    if (!passportNumber) warnings.push("Passport number was not extracted.");
    if (!nationality) warnings.push("Nationality was not extracted.");
    if (!visaType) warnings.push("Visa type was not extracted.");

    return {
      fullName,
      passportNumber,
      nationality,
      visaType,
      fields,
      method: "ai_vision",
      warnings,
      needsPageRender: false,
    };
  } catch {
    return null;
  }
}
