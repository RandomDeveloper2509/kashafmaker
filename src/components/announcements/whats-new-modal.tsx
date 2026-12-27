"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Sparkles, X, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export interface AnnouncementItem {
  id: string;
  version: string;
  date: string;
  title: string;
  summary: string;
  highlights: string[];
  tag?: string;
  tagColor?: string;
}

export const ANNOUNCEMENTS: AnnouncementItem[] = [
  {
    id: "v1.2611.26",
    version: "v1.2611.26",
    date: "Nov 26, 2026",
    title: "Redesigned Workspace & Live Ride Tracking Feed",
    summary:
      "A cleaner, faster operations interface with real-time ride monitoring, instant quick-view sheets, and streamlined navigation.",
    highlights: [
      "Live Ride Feed & Auto-Sync: The homepage now tracks today's rides in real time with animated status indicators, 10-second auto-refresh, and instant Live/Pause controls.",
      "Quick-View Slide-Over Sheet: Click any ride row to inspect route, driver, vehicle, and Kashaf PDF downloads without leaving the dashboard.",
      "Collapsible Navigation & Quick Account Menu: Collapse or expand the sidebar anytime, and access Settings or Log Out directly from the top-right account menu.",
      "One-Click CSV Export: Filter today's rides by status and export clean spreadsheets directly from the live feed.",
    ],
    tag: "Latest Update",
    tagColor: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/60",
  },
  {
    id: "v1.2611.24",
    version: "v1.2611.24",
    date: "Nov 24, 2026",
    title: "User Management & Kashaf 'Prepared By' Attribution",
    summary:
      "Full administrative control over staff profiles and personalized Kashaf document generation signatures.",
    highlights: [
      "Full User Control: Administrators can now edit user names, emails, roles, reset passwords, and delete accounts directly from Settings.",
      "Kashaf 'Prepared By' Signature: Page 2 of every generated Kashaf now features the operator's name aligned under the table, opposite the Kashaf ID.",
      "Live 'What's New' Feed: Instant access to system announcements, feature rollouts, and changelogs right from the top navigation bar.",
    ],
    tag: "User Management",
    tagColor: "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/60",
  },
  {
    id: "v1.2611.21",
    version: "v1.2611.21",
    date: "Nov 21, 2026",
    title: "Progressive Web App (PWA) & Instant Installation",
    summary: "Run Rihal Next as a standalone application on your PC, laptop, or mobile phone.",
    highlights: [
      "1-Click App Installation: Install Rihal Next directly onto Windows PC, Mac, and Android with native desktop shortcuts and home screen icons.",
      "Standalone Window Mode: Operates full-screen in its own clean window without browser URL bars, search fields, or tabs.",
      "Direct Mobile WebAPK: Configured public manifest and service worker delivery to eliminate browser shortcut fallbacks on Android.",
    ],
    tag: "PWA App",
    tagColor: "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800/60",
  },
  {
    id: "v1.2611.20",
    version: "v1.2611.20",
    date: "Nov 20, 2026",
    title: "Excel 4-Digit Year Standardization & Sequential IDs",
    summary: "Refined reporting data structures, preventing spreadsheet errors and ensuring seamless auditing.",
    highlights: [
      "4-Digit Year (YYYY): Excel ride exports format dates strictly as DD-MM-YYYY (e.g. 20-11-2026), resolving 2-digit year ambiguity errors in Microsoft Excel.",
      "Clean Sequential IDs: Export ID columns now output accurate integer sequence numbers (1700+).",
      "Full Route Filenames: PDF exports automatically include complete pickup and destination routes in the filename.",
    ],
    tag: "Reporting",
    tagColor: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/60",
  },
  {
    id: "v1.2611.18",
    version: "v1.2611.18",
    date: "Nov 18, 2026",
    title: "High-Speed AI Vision & Dual-Engine OCR",
    summary: "Enhanced visa document extraction performance with accelerated vision models and UI sorting.",
    highlights: [
      "Qwen & Gemini Vision: Upgraded visa extraction pipeline with sub-second response times and multi-key quota rotation.",
      "Interactive Passenger Sorting: Reorder passenger sequences within a ride using up/down arrow buttons with real-time index renumbering.",
      "Sanitized Visa Fields: Strips extraneous punctuation and trailing dashes from Umrah visa parsing.",
    ],
    tag: "AI & OCR",
    tagColor: "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800/60",
  },
];

const LATEST_VERSION_ID = ANNOUNCEMENTS[0].id;

export function WhatsNewButton() {
  const [isOpen, setIsOpen] = useState(false);
  const [hasUnread, setHasUnread] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [isSpread, setIsSpread] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);

  useEffect(() => {
    setMounted(true);
    try {
      const lastSeen = localStorage.getItem("rihal_last_seen_announcement");
      if (lastSeen !== LATEST_VERSION_ID) {
        setHasUnread(true);
      }
    } catch {
      // Ignore localStorage unavailable
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen]);

  const handleOpen = () => {
    setIsOpen((prev) => !prev);
    setIsSpread(false);
    setExpandedId(null);
    setDismissedIds([]);
    setHasUnread(false);
    try {
      localStorage.setItem("rihal_last_seen_announcement", LATEST_VERSION_ID);
    } catch {
      // Ignore
    }
  };

  const visibleAnnouncements = ANNOUNCEMENTS.filter((a) => !dismissedIds.includes(a.id));

  const dismissOne = (id: string) => {
    setDismissedIds((prev) => {
      const next = [...prev, id];
      if (next.length >= ANNOUNCEMENTS.length) {
        setIsOpen(false);
      }
      return next;
    });
    if (expandedId === id) setExpandedId(null);
  };

  return (
    <>
      <button
        onClick={handleOpen}
        type="button"
        title="What's New in Rihal Next"
        className={cn(
          "relative flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all cursor-pointer border",
          hasUnread || isOpen
            ? "text-foreground bg-muted border-border shadow-xs hover:bg-accent"
            : "text-muted-foreground hover:text-foreground hover:bg-muted border-transparent"
        )}
      >
        <Sparkles className={cn("h-3.5 w-3.5", hasUnread ? "text-(--live) animate-pulse" : "text-muted-foreground")} />
        <span className="hidden sm:inline">What&apos;s New</span>

        {hasUnread && (
          <span className="flex h-2 w-2 relative">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-(--live) opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-(--live)" />
          </span>
        )}
      </button>

      {/* Hover-Spreading Toast Stack */}
      {mounted &&
        isOpen &&
        createPortal(
          <div className="tallie-dashboard fixed inset-0 z-50">
            {/* Click-outside backdrop */}
            <div
              onClick={() => setIsOpen(false)}
              className="fixed inset-0 bg-black/20 backdrop-blur-[1px] animate-fade-in"
            />

            {/* Floating Notification Stack */}
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="whats-new-title"
              onMouseEnter={() => setIsSpread(true)}
              onMouseLeave={() => {
                if (!expandedId) setIsSpread(false);
              }}
              className="fixed top-16 right-3 sm:right-6 z-10 w-[calc(100vw-1.5rem)] max-w-[410px] flex flex-col gap-2.5 animate-slide-up"
            >
              {/* Stack Header Pill */}
              <div className="flex items-center justify-between rounded-xl border border-border bg-popover/95 backdrop-blur-md px-3.5 py-2 shadow-lg">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-3.5 w-3.5 text-(--live)" />
                  <h2 id="whats-new-title" className="text-xs font-semibold text-foreground">
                    What&apos;s New ({visibleAnnouncements.length})
                  </h2>
                  {!isSpread && visibleAnnouncements.length > 1 && (
                    <span className="hidden sm:inline text-[11px] text-muted-foreground">
                      • Hover to spread
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsSpread((s) => !s)}
                    className="rounded-md px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
                  >
                    {isSpread ? "Stack" : "Spread"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
                    aria-label="Close notifications"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Toast Stack Container */}
              <div
                className={cn(
                  "relative transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
                  isSpread
                    ? "flex flex-col gap-2.5 max-h-[74vh] overflow-y-auto pr-0.5 pb-1"
                    : "min-h-[168px]"
                )}
              >
                {visibleAnnouncements.map((item, idx) => {
                  const isExpanded = expandedId === item.id;
                  const stackDepth = Math.min(idx, 3);
                  const hiddenBehind = !isSpread && idx > 3;

                  return (
                    <div
                      key={item.id}
                      onClick={() => {
                        if (!isSpread) {
                          setIsSpread(true);
                          return;
                        }
                        setExpandedId((cur) => (cur === item.id ? null : item.id));
                      }}
                      style={
                        isSpread
                          ? undefined
                          : {
                              position: idx === 0 ? "relative" : "absolute",
                              top: 0,
                              left: 0,
                              right: 0,
                              zIndex: visibleAnnouncements.length - idx,
                              transform: `translateY(${stackDepth * 12}px) scale(${1 - stackDepth * 0.045})`,
                              opacity: hiddenBehind ? 0 : 1 - stackDepth * 0.14,
                              pointerEvents: hiddenBehind ? "none" : "auto",
                            }
                      }
                      className={cn(
                        "rounded-2xl border border-border bg-popover text-popover-foreground p-4 shadow-xl transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] origin-top cursor-pointer select-none",
                        isSpread && "hover:border-indigo-400/50 hover:shadow-md"
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[11px] font-semibold text-foreground">
                            {item.version}
                          </span>
                          <span className="text-[11px] text-muted-foreground">• {item.date}</span>
                          {item.tag && (
                            <span
                              className={cn(
                                "rounded-md px-1.5 py-0.5 text-[10px] font-semibold border",
                                item.tagColor || "bg-muted text-foreground border-border"
                              )}
                            >
                              {item.tag}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {isSpread && (
                            <ChevronDown
                              className={cn(
                                "h-3.5 w-3.5 text-muted-foreground transition-transform duration-200",
                                isExpanded && "rotate-180"
                              )}
                            />
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              dismissOne(item.id);
                            }}
                            aria-label="Dismiss notification"
                            className="rounded-md p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <h3 className="mt-1.5 text-sm font-semibold text-foreground leading-snug">
                        {item.title}
                      </h3>
                      <p className="mt-1 text-xs text-muted-foreground leading-relaxed line-clamp-2">
                        {item.summary}
                      </p>

                      {/* Expanded highlights when clicked */}
                      {isSpread && isExpanded && (
                        <div className="mt-3 rounded-xl border border-border bg-muted/40 p-3 space-y-1.5 animate-fade-in">
                          {item.highlights.map((highlight, hIdx) => {
                            const [prefix, ...rest] = highlight.split(":");
                            const body = rest.join(":");
                            return (
                              <div key={hIdx} className="flex items-start gap-2 text-xs text-foreground">
                                <span className="flex h-1.5 w-1.5 rounded-full bg-foreground shrink-0 mt-1.5" />
                                <div className="leading-relaxed">
                                  {body ? (
                                    <>
                                      <strong className="font-semibold text-foreground">{prefix}:</strong>
                                      <span className="text-muted-foreground">{body}</span>
                                    </>
                                  ) : (
                                    <span className="text-muted-foreground">{highlight}</span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Footer when spread */}
              {isSpread && (
                <div className="flex justify-end">
                  <Button
                    variant="default"
                    size="sm"
                    className="h-8 rounded-xl px-4 text-xs font-medium shadow-md cursor-pointer"
                    onClick={() => setIsOpen(false)}
                  >
                    Got it
                  </Button>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
