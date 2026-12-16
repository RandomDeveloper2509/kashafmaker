export interface PdfPagePreview {
  pageNumber: number;
  thumbnailUrl: string;
  suggestedSelected: boolean;
  hint?: string;
}

export interface PdfInspectionResult {
  pageCount: number;
  pages: PdfPagePreview[];
}

const VISA_SIGNALS =
  /\b(name|full\s*name|passport|nationality|citizenship|visa|iqama|iqamah|muqeem|resident|umrah|hajj|border\s*no)\b|الاسم|جواز|الجنسية|إقامة|اقامة|مقيم|تأشيرة|هوية|P<[A-Z0-9<]{5,}/i;

const TRASH_SIGNALS =
  /\b(terms\s*(?:&|and)\s*conditions|instructions|important\s+notice|disclaimer|guidelines|privacy\s+policy|dear\s+(?:traveler|applicant|passenger|customer)|for\s+more\s+information|please\s+note|general\s+rules)\b|تعليمات|شروط\s*و?أحكام|ملاحظات\s*هامة/i;

/**
 * Heuristic check to flag blank or boilerplate instruction pages on multi-page PDFs
 * so they are unchecked by default before scanning.
 */
export function classifyPdfPageText(
  text: string,
  hasVisualContent = true
): { suggestedSelected: boolean; hint?: string } {
  const clean = text.replace(/\s+/g, " ").trim();

  if (!clean) {
    if (!hasVisualContent) {
      return { suggestedSelected: false, hint: "Blank page" };
    }
    return { suggestedSelected: true };
  }

  const hasVisaSignal = VISA_SIGNALS.test(clean);
  if (hasVisaSignal) {
    return { suggestedSelected: true };
  }

  if (TRASH_SIGNALS.test(clean)) {
    return { suggestedSelected: false, hint: "Instructions / non-visa page" };
  }

  if (clean.length < 25 && !hasVisualContent) {
    return { suggestedSelected: false, hint: "Mostly empty" };
  }

  return { suggestedSelected: true };
}

function canvasHasVisualContent(context: CanvasRenderingContext2D, width: number, height: number): boolean {
  try {
    const data = context.getImageData(0, 0, width, height).data;
    // Sample every 16th pixel for speed
    let nonWhite = 0;
    const step = 16 * 4;
    const totalSamples = Math.max(1, Math.floor(data.length / step));
    for (let i = 0; i < data.length; i += step) {
      if (data[i] < 245 || data[i + 1] < 245 || data[i + 2] < 245) {
        nonWhite++;
      }
    }
    return nonWhite / totalSamples > 0.008;
  } catch {
    return true;
  }
}

export async function inspectPdfPages(file: File, maxPages = 20): Promise<PdfInspectionResult> {
  const pdfjs = await import("pdfjs-dist");
  try {
    if (!pdfjs.GlobalWorkerOptions.workerSrc) {
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    }
  } catch {
    // Ignore worker assignment error
  }

  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({
    data,
    isEvalSupported: false,
    useSystemFonts: true,
    stopAtErrors: false,
    password: "",
  }).promise;

  if (pdf.numPages <= 1) {
    return { pageCount: pdf.numPages, pages: [] };
  }

  const count = Math.min(pdf.numPages, maxPages);
  const pages: PdfPagePreview[] = [];

  for (let pageNumber = 1; pageNumber <= count; pageNumber++) {
    const page = await pdf.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 0.55 });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const context = canvas.getContext("2d", { willReadFrequently: true });

    let thumbnailUrl = "";
    let hasVisual = true;
    if (context) {
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: context, viewport }).promise;
      hasVisual = canvasHasVisualContent(context, canvas.width, canvas.height);
      thumbnailUrl = canvas.toDataURL("image/jpeg", 0.7);
    }

    let pageText = "";
    try {
      const content = await page.getTextContent();
      pageText = content.items
        .map((item) => ("str" in item ? item.str ?? "" : ""))
        .join(" ");
    } catch {
      pageText = "";
    }

    const { suggestedSelected, hint } = classifyPdfPageText(pageText, hasVisual);
    pages.push({
      pageNumber,
      thumbnailUrl,
      suggestedSelected: pageNumber === 1 && !hint ? true : suggestedSelected,
      hint,
    });
  }

  return { pageCount: pdf.numPages, pages };
}

export async function renderPdfPagesToBlobs(file: File, maxPages = 2): Promise<Blob[]> {
  const pdfjs = await import("pdfjs-dist");

  // Fallback to in-thread parsing if worker is not readily accessible
  try {
    if (!pdfjs.GlobalWorkerOptions.workerSrc) {
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    }
  } catch {
    // Ignore worker assignment error
  }

  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjs.getDocument({
    data,
    isEvalSupported: false,
    useSystemFonts: true,
  });

  const pdf = await loadingTask.promise;
  const blobs: Blob[] = [];
  const count = Math.min(pdf.numPages, maxPages);

  for (let pageNumber = 1; pageNumber <= count; pageNumber++) {
    const page = await pdf.getPage(pageNumber);
    // 2.5 scale produces ~200-300 DPI for standard A4, optimal for OCR
    const viewport = page.getViewport({ scale: 2.5 });
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Could not prepare the PDF page for OCR.");

    // Fill pure white background so transparent PDF areas do not become black
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: context, viewport }).promise;

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => {
        if (result) resolve(result);
        else reject(new Error("Could not render the PDF page."));
      }, "image/png");
    });
    blobs.push(blob);
  }

  return blobs;
}
