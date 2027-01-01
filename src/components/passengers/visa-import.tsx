"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FileUp, Loader2, ScanSearch, ChevronLeft, ChevronRight, CheckCircle2, X, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { inspectPdfPages, renderPdfPagesToBlobs, type PdfPagePreview } from "@/lib/visa/client-render-pdf";
import { isExtractionComplete, mergeExtractions } from "@/lib/visa/parse-fields";
import type { FieldResult, VisaExtractionResult, VisaFieldKey } from "@/lib/visa/types";
import type { PassengerVisaFields } from "@/lib/visa/apply-fields";

const FIELD_META: Array<{ key: VisaFieldKey; label: string }> = [
  { key: "fullName", label: "Full Name" },
  { key: "passportNumber", label: "Passport / Iqamah Number" },
  { key: "nationality", label: "Nationality" },
];

const EMPTY_DRAFT: PassengerVisaFields = {
  fullName: "",
  passportNumber: "",
  nationality: "",
  visaType: "",
};

interface ScanState {
  id: string;
  file: File;
  previewUrl: string;
  status: "pending" | "scanning" | "done" | "error";
  result: VisaExtractionResult | null;
  draft: PassengerVisaFields;
  error: string;
  confirmed: boolean;
  abortController?: AbortController;
}

interface PendingPdfChoice {
  file: File;
  pages: Array<PdfPagePreview & { selected: boolean }>;
}

interface VisaImportButtonProps {
  onConfirm: (fields: PassengerVisaFields) => void;
  onConfirmMultiple?: (passengers: PassengerVisaFields[]) => void | Promise<void>;
  disabled?: boolean;
  label?: string;
  className?: string;
}

export function VisaImportButton({
  onConfirm,
  onConfirmMultiple,
  disabled,
  label = "Import from Visa",
  className,
}: VisaImportButtonProps) {
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const queueCancelledRef = useRef(false);
  const [open, setOpen] = useState(false);
  const [scans, setScans] = useState<ScanState[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [preparing, setPreparing] = useState(false);
  const [pendingPdfs, setPendingPdfs] = useState<PendingPdfChoice[]>([]);
  const [singleFiles, setSingleFiles] = useState<File[]>([]);

  // Revoke all object URLs on unmount
  useEffect(() => {
    return () => {
      scans.forEach((s) => URL.revokeObjectURL(s.previewUrl));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const reset = () => {
    queueCancelledRef.current = true;
    scans.forEach((s) => URL.revokeObjectURL(s.previewUrl));
    setScans([]);
    setPendingPdfs([]);
    setSingleFiles([]);
    setPreparing(false);
    setCurrentIdx(0);
    if (inputRef.current) inputRef.current.value = "";
  };

  const close = () => {
    queueCancelledRef.current = true;
    // Force-cancel any in-progress scans
    setScans((prev) =>
      prev.map((s) => {
        if (s.status === "scanning") {
          s.abortController?.abort();
          return { ...s, status: "error", error: "Cancelled", abortController: undefined };
        }
        return s;
      })
    );
    setOpen(false);
    reset();
  };

  const extractFile = async (selected: File, renderedPage?: Blob, signal?: AbortSignal, ocrOnly?: boolean) => {
    const formData = new FormData();
    formData.append(
      "file",
      renderedPage ? new File([renderedPage], "visa-page.png", { type: "image/png" }) : selected
    );
    if (ocrOnly) {
      formData.append("ocrOnly", "true");
    }
    const res = await fetch("/api/extract-visa", { method: "POST", body: formData, signal });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || "Failed to extract visa information");
    return payload as VisaExtractionResult;
  };

  const scanOne = async (scanId: string, file: File): Promise<VisaExtractionResult | null> => {
    const controller = new AbortController();
    const signal = controller.signal;

    // Hard timeout: auto-abort after 45s so key failover / OCR fallback never gets cut off mid-flight
    const hardTimeout = setTimeout(() => controller.abort(), 45000);

    // Mark as scanning, store controller
    setScans((prev) =>
      prev.map((s) =>
        s.id === scanId ? { ...s, status: "scanning", error: "", abortController: controller } : s
      )
    );

    try {
      let payload = await extractFile(file, undefined, signal);
      const isPdf =
        file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
      if (payload.needsPageRender && (!payload.fullName || !payload.passportNumber) && isPdf) {
        const pages = await renderPdfPagesToBlobs(file, 2);
        for (const page of pages) {
          if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
          // Send rendered PDF pages as normal images so AI Vision can read them
          const pagePayload = await extractFile(file, page, signal);
          payload = mergeExtractions(payload, pagePayload);
          if (isExtractionComplete(payload)) break;
        }
      }
      clearTimeout(hardTimeout);
      const draft: PassengerVisaFields = {
        fullName: payload.fullName,
        passportNumber: payload.passportNumber,
        nationality: payload.nationality,
        visaType: payload.visaType,
      };
      setScans((prev) =>
        prev.map((s) =>
          s.id === scanId ? { ...s, status: "done", result: payload, draft, abortController: undefined } : s
        )
      );
      return payload;
    } catch (err) {
      clearTimeout(hardTimeout);
      if ((err as Error)?.name === "AbortError") {
        // If the hard timeout fired, show a friendly error instead of silently cancelling
        setScans((prev) =>
          prev.map((s) =>
            s.id === scanId && s.status === "scanning"
              ? { ...s, status: "error", error: "Scan timed out — tap Retry", abortController: undefined }
              : s
          )
        );
        return null;
      }
      setScans((prev) =>
        prev.map((s) =>
          s.id === scanId
            ? { ...s, status: "error", error: err instanceof Error ? err.message : "Extraction failed", abortController: undefined }
            : s
        )
      );
      return null;
    }
  };

  const splitPdfSelectedPages = async (
    file: File,
    selectedPageNumbers: number[]
  ): Promise<File[]> => {
    const baseName = file.name.replace(/\.pdf$/i, "");
    const targetSet = new Set(selectedPageNumbers);
    try {
      const { PDFDocument } = await import("pdf-lib");
      const bytes = new Uint8Array(await file.arrayBuffer());
      const srcDoc = await PDFDocument.load(bytes, {
        ignoreEncryption: true,
        throwOnInvalidObject: false,
        updateMetadata: false,
      });
      const out: File[] = [];
      for (const pageNum of selectedPageNumbers) {
        if (pageNum < 1 || pageNum > srcDoc.getPageCount()) continue;
        const singleDoc = await PDFDocument.create();
        const [copiedPage] = await singleDoc.copyPages(srcDoc, [pageNum - 1]);
        singleDoc.addPage(copiedPage);
        const singleBytes = await singleDoc.save();
        out.push(
          new File([new Uint8Array(singleBytes)], `${baseName} (Page ${pageNum}).pdf`, {
            type: "application/pdf",
          })
        );
      }
      return out;
    } catch {
      try {
        const maxNeeded = Math.max(...selectedPageNumbers, 1);
        const blobs = await renderPdfPagesToBlobs(file, maxNeeded);
        const out: File[] = [];
        blobs.forEach((blob, idx) => {
          const pageNum = idx + 1;
          if (targetSet.has(pageNum)) {
            out.push(new File([blob], `${baseName} (Page ${pageNum}).png`, { type: "image/png" }));
          }
        });
        return out;
      } catch {
        return [file];
      }
    }
  };

  const startScans = (filesToScan: File[]) => {
    if (filesToScan.length === 0) return;
    queueCancelledRef.current = false;
    scans.forEach((s) => URL.revokeObjectURL(s.previewUrl));

    const newScans: ScanState[] = filesToScan.map((f, i) => ({
      id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
      file: f,
      previewUrl: URL.createObjectURL(f),
      status: "pending",
      result: null,
      draft: { ...EMPTY_DRAFT },
      error: "",
      confirmed: false,
    }));

    setPendingPdfs([]);
    setSingleFiles([]);
    setScans(newScans);
    setCurrentIdx(0);
    setOpen(true);

    // Sequential queue — process one by one with delay only when AI Vision was used
    const runQueue = async () => {
      for (let i = 0; i < newScans.length; i++) {
        if (queueCancelledRef.current) break;
        const res = await scanOne(newScans[i].id, newScans[i].file);
        if (i < newScans.length - 1 && !queueCancelledRef.current && res?.method === "ai_vision") {
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
    };
    void runQueue();
  };

  const handleFiles = async (files: File[]) => {
    if (files.length === 0) return;
    if (inputRef.current) inputRef.current.value = "";

    scans.forEach((s) => URL.revokeObjectURL(s.previewUrl));
    setScans([]);
    setPendingPdfs([]);
    setSingleFiles([]);
    setPreparing(true);
    setOpen(true);

    const multiPdfs: PendingPdfChoice[] = [];
    const singles: File[] = [];

    for (const file of files) {
      const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
      if (!isPdf) {
        singles.push(file);
        continue;
      }
      try {
        const info = await inspectPdfPages(file, 20);
        if (info.pageCount > 1 && info.pages.length > 1) {
          multiPdfs.push({
            file,
            pages: info.pages.map((p) => ({ ...p, selected: p.suggestedSelected })),
          });
        } else {
          singles.push(file);
        }
      } catch {
        singles.push(file);
      }
    }

    setPreparing(false);

    if (multiPdfs.length > 0) {
      setPendingPdfs(multiPdfs);
      setSingleFiles(singles);
      return;
    }

    startScans(singles);
  };

  const togglePendingPage = (pdfIdx: number, pageNumber: number) => {
    setPendingPdfs((prev) =>
      prev.map((pdf, i) =>
        i !== pdfIdx
          ? pdf
          : {
              ...pdf,
              pages: pdf.pages.map((p) =>
                p.pageNumber === pageNumber ? { ...p, selected: !p.selected } : p
              ),
            }
      )
    );
  };

  const setAllPendingPages = (mode: "all" | "first" | "none") => {
    setPendingPdfs((prev) =>
      prev.map((pdf) => ({
        ...pdf,
        pages: pdf.pages.map((p) => ({
          ...p,
          selected: mode === "all" ? true : mode === "first" ? p.pageNumber === 1 : false,
        })),
      }))
    );
  };

  const startFromPagePicker = async (firstPageOnly = false) => {
    setPreparing(true);
    const filesToScan: File[] = [...singleFiles];
    for (const pdf of pendingPdfs) {
      const selectedNums = firstPageOnly
        ? [1]
        : pdf.pages.filter((p) => p.selected).map((p) => p.pageNumber);
      if (selectedNums.length > 0) {
        const split = await splitPdfSelectedPages(pdf.file, selectedNums);
        filesToScan.push(...split);
      }
    }
    setPreparing(false);
    if (filesToScan.length === 0) {
      toast("Select at least one page to scan", "error");
      return;
    }
    startScans(filesToScan);
  };

  const removeScan = (idx: number) => {
    const target = scans[idx];
    if (!target) return;
    target.abortController?.abort();
    URL.revokeObjectURL(target.previewUrl);
    const next = scans.filter((_, i) => i !== idx);
    setScans(next);
    if (next.length === 0) {
      setOpen(false);
      reset();
    } else if (currentIdx >= next.length) {
      setCurrentIdx(next.length - 1);
    }
  };

  const retry = (idx: number) => {
    const scan = scans[idx];
    if (!scan || scan.status === "scanning") return;
    void scanOne(scan.id, scan.file);
  };

  const confirmCurrent = () => {
    const scan = scans[currentIdx];
    if (!scan || scan.status !== "done") return;
    onConfirm({
      fullName: scan.draft.fullName.trim(),
      passportNumber: scan.draft.passportNumber.trim(),
      nationality: scan.draft.nationality.trim(),
      visaType: scan.draft.visaType.trim(),
    });
    toast(
      `Visa fields for "${scan.draft.fullName || "passenger"}" copied into the form.`,
      "success"
    );
    // Mark as confirmed and advance
    setScans((prev) =>
      prev.map((s, i) => (i === currentIdx ? { ...s, confirmed: true } : s))
    );
    // Move to next unconfirmed if possible
    const nextIdx = scans.findIndex((s, i) => i > currentIdx && !s.confirmed);
    if (nextIdx !== -1) setCurrentIdx(nextIdx);
  };

  const confirmAll = async () => {
    const readyScans = scans.filter(
      (s) => s.status === "done" && (s.draft.fullName.trim() || s.draft.passportNumber.trim())
    );
    if (readyScans.length === 0) {
      toast("No completed visa extractions to import", "error");
      return;
    }

    const allDrafts = readyScans.map((s, idx) => ({
      fullName: s.draft.fullName.trim() || `Passenger ${idx + 1} (${s.draft.passportNumber.trim() || "Visa"})`,
      passportNumber: s.draft.passportNumber.trim(),
      nationality: s.draft.nationality.trim(),
      visaType: s.draft.visaType.trim(),
    }));

    if (onConfirmMultiple) {
      await onConfirmMultiple(allDrafts);
    } else {
      for (const draft of allDrafts) {
        onConfirm(draft);
      }
    }

    toast(`Imported ${allDrafts.length} passenger(s) into form`, "success");
    setOpen(false);
    reset();
  };

  const updateDraft = (idx: number, key: VisaFieldKey, value: string) => {
    setScans((prev) =>
      prev.map((s, i) =>
        i === idx ? { ...s, draft: { ...s.draft, [key]: value } } : s
      )
    );
  };

  const current = scans[currentIdx];
  const totalConfirmed = scans.filter((s) => s.confirmed).length;
  const anyScanning = scans.some((s) => s.status === "scanning");

  return (
    <>
      <Button
        type="button"
        variant="outline"
        disabled={disabled || anyScanning}
        onClick={() => inputRef.current?.click()}
        className={className}
      >
        <ScanSearch className="h-4 w-4" />
        {label}
        {scans.length > 1 && (
          <span className="ml-1 rounded-full bg-indigo-100 px-1.5 py-0.5 text-xs font-medium text-indigo-700">
            {totalConfirmed}/{scans.length}
          </span>
        )}
      </Button>

      {/* Hidden file input — multiple files allowed */}
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        accept="application/pdf,image/jpeg,image/jpg,image/png,image/webp,image/gif,image/bmp,image/tiff,.pdf,.jpg,.jpeg,.png,.webp,.gif,.bmp,.tif,.tiff"
        multiple
        onChange={(event) => {
          const files = Array.from(event.target.files || []);
          if (files.length > 0) handleFiles(files);
        }}
      />

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <Modal
            open={open}
            onClose={close}
            title={
              preparing
                ? "Inspecting PDF pages…"
                : pendingPdfs.length > 0
                ? "Select PDF pages to scan"
                : scans.length > 1
                ? `Scan visa ${currentIdx + 1} of ${scans.length}`
                : "Review visa extraction"
            }
            size="xl"
            overlayClassName="z-[80]"
          >
            {preparing && (
              <div className="flex flex-col items-center justify-center gap-3 py-14 text-sm text-muted-foreground">
                <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
                <p>Checking PDF pages and filtering blank / non-visa pages…</p>
              </div>
            )}

            {!preparing && pendingPdfs.length > 0 && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 px-4 py-3">
                  <div className="text-xs sm:text-sm text-muted-foreground">
                    Uncheck any trash, blank, or instruction pages before scanning.
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void startFromPagePicker(true)}
                    >
                      1st Page Only
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setAllPendingPages("all")}
                    >
                      Select All
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setAllPendingPages("none")}
                    >
                      Clear
                    </Button>
                  </div>
                </div>

                {pendingPdfs.map((pdf, pdfIdx) => (
                  <div key={pdf.file.name + pdfIdx} className="space-y-3">
                    <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      <span className="truncate">{pdf.file.name}</span>
                      <span>
                        {pdf.pages.filter((p) => p.selected).length} / {pdf.pages.length} selected
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 max-h-[50dvh] overflow-y-auto p-1">
                      {pdf.pages.map((p) => (
                        <button
                          key={p.pageNumber}
                          type="button"
                          onClick={() => togglePendingPage(pdfIdx, p.pageNumber)}
                          className={cn(
                            "group relative flex flex-col overflow-hidden rounded-xl border text-left transition-all",
                            p.selected
                              ? "border-indigo-500 ring-2 ring-indigo-500/20 bg-indigo-50/30"
                              : "border-border bg-card opacity-65 hover:opacity-100"
                          )}
                        >
                          <div className="relative aspect-[3/4] w-full bg-muted overflow-hidden">
                            {p.thumbnailUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={p.thumbnailUrl}
                                alt={`Page ${p.pageNumber}`}
                                className="h-full w-full object-contain bg-white"
                              />
                            ) : (
                              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                                Page {p.pageNumber}
                              </div>
                            )}
                            <span
                              className={cn(
                                "absolute top-2 right-2 flex h-5 w-5 items-center justify-center rounded-md border text-white shadow-sm",
                                p.selected
                                  ? "border-indigo-600 bg-indigo-600"
                                  : "border-slate-300 bg-white/90 text-transparent"
                              )}
                            >
                              <Check className="h-3.5 w-3.5" />
                            </span>
                          </div>
                          <div className="px-2.5 py-2">
                            <p className="text-xs font-semibold text-foreground">
                              Page {p.pageNumber}
                            </p>
                            {p.hint && (
                              <p className="text-[11px] text-amber-600 truncate" title={p.hint}>
                                {p.hint}
                              </p>
                            )}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}

                {singleFiles.length > 0 && (
                  <p className="text-xs text-muted-foreground">
                    + {singleFiles.length} other file(s) will also be scanned.
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
                  <Button type="button" variant="outline" onClick={close}>
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    onClick={() => void startFromPagePicker(false)}
                    disabled={
                      singleFiles.length +
                        pendingPdfs.reduce(
                          (acc, pdf) => acc + pdf.pages.filter((p) => p.selected).length,
                          0
                        ) ===
                      0
                    }
                    className="w-full sm:w-auto bg-indigo-600 hover:bg-indigo-700 text-white font-medium"
                  >
                    <ScanSearch className="h-4 w-4 mr-1.5" />
                    Scan Selected (
                    {singleFiles.length +
                      pendingPdfs.reduce(
                        (acc, pdf) => acc + pdf.pages.filter((p) => p.selected).length,
                        0
                      )}
                    )
                  </Button>
                </div>
              </div>
            )}

            {/* Multi-file tab strip */}
            {!preparing && pendingPdfs.length === 0 && scans.length > 1 && (
              <div className="mb-4 flex flex-wrap gap-2">
                {scans.map((s, i) => (
                  <div
                    key={s.id}
                    className={cn(
                      "inline-flex items-center rounded-full text-xs font-medium transition-colors",
                      i === currentIdx
                        ? "bg-indigo-600 text-white"
                        : s.confirmed
                        ? "bg-emerald-100 text-emerald-700"
                        : s.status === "error"
                        ? "bg-red-100 text-red-700"
                        : s.status === "scanning"
                        ? "bg-amber-100 text-amber-700"
                        : "bg-muted text-muted-foreground"
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setCurrentIdx(i)}
                      className="flex items-center gap-1.5 pl-3 pr-1.5 py-1"
                    >
                      {s.confirmed ? (
                        <CheckCircle2 className="h-3 w-3" />
                      ) : s.status === "scanning" ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : null}
                      Visa {i + 1}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeScan(i)}
                      title="Skip / remove this page"
                      className="pr-2.5 pl-1 py-1 opacity-70 hover:opacity-100"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {!preparing && pendingPdfs.length === 0 && current && (
              <div className="grid gap-6 lg:grid-cols-2">
                {/* Preview panel */}
                <div className="overflow-hidden rounded-xl border border-border bg-muted/50">
                  <div className="border-b border-border px-4 py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {current.file.name}
                  </div>
                  <div className="flex min-h-[200px] sm:min-h-[280px] items-center justify-center p-2.5 sm:p-3">
                    {isImageFile(current.file) ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={current.previewUrl}
                        alt="Uploaded visa"
                        className="max-h-[240px] sm:max-h-[420px] w-full object-contain"
                      />
                    ) : (
                      <iframe
                        title="Visa PDF preview"
                        src={current.previewUrl}
                        className="h-[240px] sm:h-[420px] w-full rounded-md bg-card"
                      />
                    )}
                  </div>
                </div>

                {/* Fields panel */}
                <div className="space-y-4">
                  {current.status === "scanning" && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-indigo-100 bg-indigo-50 px-3 py-2 text-sm text-indigo-800">
                      <div className="flex items-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                        <span>Scanning visa document…</span>
                      </div>
                      <button
                        type="button"
                        className="text-xs text-indigo-600 underline hover:text-indigo-800"
                        onClick={() => {
                          current.abortController?.abort();
                          setScans((prev) =>
                            prev.map((s, i) =>
                              i === currentIdx
                                ? { ...s, status: "error", error: "Cancelled", abortController: undefined }
                                : s
                            )
                          );
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                  {current.status === "error" && (
                    <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                      {current.error}
                    </div>
                  )}
                  {current.confirmed && (
                    <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                      <CheckCircle2 className="h-4 w-4" />
                      Added to form — select another visa or close.
                    </div>
                  )}
                  {current.result && !current.confirmed && (
                    <div className="flex items-center justify-between rounded-lg border border-border bg-muted/50/80 px-3 py-2 text-xs">
                      <span className="flex items-center gap-1.5 font-medium">
                        {current.result.method === "ai_vision" ? (
                          <>
                            <span className="inline-block h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                            <span className="font-semibold text-emerald-800">Extracted via AI Vision</span>
                          </>
                        ) : (
                          <>
                            <span className="inline-block h-2 w-2 rounded-full bg-blue-500" />
                            <span className="text-foreground">Extracted via {methodLabel(current.result.method)}</span>
                          </>
                        )}
                      </span>
                      <span className="text-muted-foreground text-[11px]">
                        Review fields below
                      </span>
                    </div>
                  )}

                  {current.status === "done" &&
                    !current.draft.fullName.trim() &&
                    !current.draft.passportNumber.trim() && (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                        <span>No visa or Iqamah detected on this page — it will be ignored on import.</span>
                        {scans.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeScan(currentIdx)}
                            className="shrink-0 font-semibold underline hover:text-amber-950"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    )}
                  {FIELD_META.map(({ key, label }) => {
                    const meta = current.result?.fields[key];
                    return (
                      <ReviewField
                        key={key}
                        label={label}
                        value={current.draft[key]}
                        meta={meta}
                        disabled={current.status === "scanning" || current.confirmed}
                        onChange={(value) => updateDraft(currentIdx, key, value)}
                      />
                    );
                  })}

                  {/* Navigation + actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
                    <div className="flex gap-2">
                      {scans.length > 1 && (
                        <>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={currentIdx === 0}
                            onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                          >
                            <ChevronLeft className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={currentIdx === scans.length - 1}
                            onClick={() => setCurrentIdx((i) => Math.min(scans.length - 1, i + 1))}
                          >
                            <ChevronRight className="h-4 w-4" />
                          </Button>
                        </>
                      )}
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => retry(currentIdx)}
                        disabled={current.status === "scanning"}
                      >
                        <FileUp className="h-4 w-4" />
                        Retry
                      </Button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button type="button" variant="outline" onClick={close}>
                        Cancel
                      </Button>
                      {scans.length > 1 && (
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={confirmCurrent}
                          disabled={current.status !== "done" || current.confirmed}
                        >
                          {current.confirmed ? "Added Current" : "Add Current Only"}
                        </Button>
                      )}
                      <Button
                        type="button"
                        onClick={confirmAll}
                        disabled={
                          scans.filter((s) => s.status === "done").length === 0 || anyScanning
                        }
                        className="w-full sm:w-auto bg-indigo-600 hover:bg-indigo-700 text-white font-medium"
                      >
                        <CheckCircle2 className="h-4 w-4 mr-1.5" />
                        {scans.length > 1
                          ? `Confirm & Fill All (${scans.filter((s) => s.status === "done").length}) Passengers`
                          : "Confirm & Fill Passenger"}
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </Modal>,
          document.body
        )}
    </>
  );
}

function ReviewField({
  label,
  value,
  meta,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  meta?: FieldResult;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const status = !value ? "missing" : meta?.status === "ok" && value === meta.value ? "ok" : "needs_review";
  return (
    <div>
      <Input
        label={label}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className={cn(
          status === "missing" && "border-red-300 bg-red-50",
          status === "needs_review" && "border-amber-300 bg-amber-50",
          status === "ok" && "border-emerald-300"
        )}
      />
      <p className="mt-1 text-xs text-muted-foreground">
        {status === "missing"
          ? "Missing — leave blank unless you can read it from the document."
          : status === "needs_review"
          ? meta?.warning || "Please confirm this value against the document."
          : "Matched from a labeled field. Still confirm before saving."}
      </p>
    </div>
  );
}

function isImageFile(file: File) {
  return file.type.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp|tiff?)$/i.test(file.name);
}

function methodLabel(method: VisaExtractionResult["method"]) {
  if (method === "ai_vision") return "AI Vision";
  if (method === "pdf_text") return "PDF text";
  if (method === "hybrid") return "PDF text plus OCR";
  return "OCR";
}
