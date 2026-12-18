import { NextRequest, NextResponse } from "next/server";
import { auth, hasPermission } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { readFile, deleteFile } from "@/lib/storage";
import { pdfContentDisposition } from "@/lib/utils";

async function servePdf(request: NextRequest, id: string, download: boolean) {
  const document = await prisma.kashafDocument.findUnique({
    where: { id },
    select: {
      id: true,
      documentNumber: true,
      pdfData: true,
      filePath: true,
      updatedAt: true,
      ride: { select: { pickup: true, destination: true } },
    },
  });
  if (!document) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const etag = `"${document.id}-${document.updatedAt.getTime()}-${download ? "dl" : "view"}"`;
  if (request.headers.get("if-none-match") === etag) {
    return new NextResponse(null, {
      status: 304,
      headers: {
        ETag: etag,
        "Cache-Control": "private, max-age=30, must-revalidate",
      },
    });
  }

  let buffer: Buffer | null = null;

  // First try to get PDF from database (permanent storage)
  if (document.pdfData) {
    try {
      buffer = Buffer.from(document.pdfData, 'base64');
    } catch {
      buffer = null;
    }
  }

  // If not in database, try to read from disk
  if (!buffer && document.filePath) {
    try {
      buffer = await readFile(document.filePath);
    } catch {
      buffer = null;
    }
  }

  let fallbackSnapshot: Record<string, unknown> | null = null;

  // Self-healing: if PDF is missing from both database and disk, regenerate from snapshot!
  if (!buffer) {
    try {
      const fullDoc = await prisma.kashafDocument.findUnique({
        where: { id },
        select: { snapshot: true, template: true },
      });
      fallbackSnapshot = (fullDoc?.snapshot as Record<string, unknown> | null) ?? null;

      if (fallbackSnapshot) {
        const { generateKashafPdf, buildContextFromSnapshot, isNbisStyleTemplate, getNbisKashafFieldConfig } = await import("@/lib/pdf");
        const { saveFile } = await import("@/lib/storage");
        const context = buildContextFromSnapshot(fallbackSnapshot);

        // Use template config from snapshot if available (preserves original template), otherwise use current template
        const templateSnap = fallbackSnapshot.template as Record<string, unknown> | undefined;
        let fieldConfig: unknown;
        let templateFilePath: string;

        if (templateSnap && templateSnap.fieldConfig && templateSnap.filePath) {
          // Use the template configuration from the snapshot (what was used when the document was created)
          fieldConfig = templateSnap.fieldConfig;
          templateFilePath = templateSnap.filePath as string;
        } else if (fullDoc?.template) {
          // Fallback to current template from database (for backward compatibility with old documents)
          fieldConfig = isNbisStyleTemplate(fullDoc.template.pageCount)
            ? getNbisKashafFieldConfig()
            : fullDoc.template.fieldConfig;
          templateFilePath = fullDoc.template.filePath;
        } else {
          throw new Error("No template available for regeneration");
        }

        const pdfBytes = await generateKashafPdf(templateFilePath, fieldConfig as import("@/lib/pdf").TemplateFieldConfig, context);
        buffer = Buffer.from(pdfBytes);

        // Save to database and disk for future use
        let newPath: string | undefined;
        try {
          newPath = await saveFile("documents", buffer, `${document.documentNumber}.pdf`);
        } catch {
          /* ignore disk cache failure */
        }
        try {
          await prisma.kashafDocument.update({
            where: { id },
            data: {
              pdfData: buffer.toString('base64'),
              ...(newPath ? { filePath: newPath } : {}),
            },
          });
        } catch {
          /* ignore database update failure */
        }
      }
    } catch (regenError) {
      console.error("Failed to regenerate missing PDF:", regenError);
    }
  }

  if (!buffer) {
    return NextResponse.json({ error: "PDF file is missing" }, { status: 404 });
  }

  let filename = document.documentNumber;
  const p = (document.ride?.pickup || (fallbackSnapshot as any)?.ride?.pickup || "").trim();
  const d = (document.ride?.destination || (fallbackSnapshot as any)?.ride?.destination || "").trim();
  const route = p && d ? (d.toLowerCase().startsWith("to ") ? `${p} ${d}` : `${p} to ${d}`) : (p || d || "");

  if (route && !filename.toLowerCase().includes(route.toLowerCase())) {
    // If filename only had destination at the end, replace with full route; otherwise append with space
    if (d && filename.toLowerCase().includes(d.toLowerCase())) {
      filename = filename.replace(new RegExp(`\\s*-\\s*${d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i'), ` ${route}`);
    } else {
      filename = `${filename} ${route}`;
    }
  }

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": pdfContentDisposition(filename, download),
      "ETag": etag,
      "Cache-Control": "private, max-age=30, must-revalidate",
    },
  });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const downloadParam = request.nextUrl.searchParams.get("download");
  const download = downloadParam === "1" || downloadParam === "true";
  const pdfParam = request.nextUrl.searchParams.get("pdf");
  const pdf = pdfParam === "1" || pdfParam === "true";

  if (download || pdf) {
    return servePdf(request, id, download);
  }

  const document = await prisma.kashafDocument.findUnique({
    where: { id },
    select: {
      id: true,
      documentNumber: true,
      rideId: true,
      templateId: true,
      filePath: true,
      status: true,
      passengerCount: true,
      createdAt: true,
      updatedAt: true,
      ride: { include: { driver: true, vehicle: true, passengers: { include: { passenger: true } } } },
      template: { select: { id: true, name: true, pageCount: true } },
    },
  });

  if (!document) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(document);
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  if (!session || !hasPermission(session.user.role, "operate")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const document = await prisma.kashafDocument.findUnique({
    where: { id },
    select: { id: true, filePath: true },
  });
  if (!document) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (document.filePath) {
    await deleteFile(document.filePath);
  }
  await prisma.kashafDocument.delete({ where: { id } });
  return NextResponse.json({ success: true });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  if (!session || !hasPermission(session.user.role, "operate")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  if (body.action !== "regenerate") {
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }

  const existing = await prisma.kashafDocument.findUnique({
    where: { id },
    select: { id: true, rideId: true, templateId: true, snapshot: true },
  });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { generateKashafForRide } = await import("@/services/rides");
  try {
    // Regenerate using the same templateId to preserve template choice
    const document = await generateKashafForRide(
      existing.rideId,
      existing.templateId,
      session.user.name || ((existing.snapshot as Record<string, unknown>)?.prepared_by as string) || undefined
    );
    return NextResponse.json(document, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to regenerate";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
