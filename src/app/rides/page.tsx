"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AppLayout } from "@/components/layout/app-layout";
import {
  PageHeader, Card, CardContent, Badge, EmptyState, LoadingSpinner, ConfirmDialog, StatusDot, Modal,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import {
  Plus, Search, MapPin, Users, Car, ArrowRight, FileText, Trash2, Edit, Download, FileSpreadsheet,
  ArrowUpDown, ArrowUp, ArrowDown, CheckCircle2,
} from "lucide-react";
import { formatDate } from "@/lib/utils";
import { useDebouncedValue } from "@/lib/hooks/use-debounced-value";

interface Ride {
  id: string;
  rideNumber: string;
  date: string;
  time: string;
  pickup: string;
  destination: string;
  fare: number | null;
  status: string;
  driver: { name: string } | null;
  vehicle: { make: string; model: string; plateNumber: string } | null;
  kashafDocuments: Array<{ id: string }>;
  _count: { passengers: number };
}

const statusVariant = (status: string) => {
  switch (status) {
    case "COMPLETED": return "success" as const;
    case "IN_PROGRESS": return "info" as const;
    case "CANCELLED": return "danger" as const;
    default: return "warning" as const;
  }
};

const statusDot = (status: string): "success" | "info" | "danger" | "warning" => {
  switch (status) {
    case "COMPLETED": return "success";
    case "IN_PROGRESS": return "info";
    case "CANCELLED": return "danger";
    default: return "warning";
  }
};

const PAGE_SIZE = 8;

type SortKey = "rideNumber" | "date" | "route" | "driver" | "status" | "vehicle" | "pax" | "fare" | "kashaf";
type SortDir = "asc" | "desc";

/** Extracts the short 4-digit Kashaf number from R-YYYYMMDD-XXXX */
function shortRideNumber(rideNumber: string): string {
  const parts = rideNumber.split("-");
  return parts.length > 1 ? parts[parts.length - 1] : rideNumber;
}

/** Returns local YYYY-MM-DD (no UTC shift) */
function localDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export default function RidesPage() {
  const { toast } = useToast();
  const [rides, setRides] = useState<Ride[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const debouncedSearch = useDebouncedValue(search, 300);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
    setPage(1);
  };

  const sortedRides = useMemo(() => {
    if (!sortKey) return rides;
    const dir = sortDir === "asc" ? 1 : -1;
    return [...rides].sort((a, b) => {
      switch (sortKey) {
        case "rideNumber": {
          const sa = shortRideNumber(a.rideNumber);
          const sb = shortRideNumber(b.rideNumber);
          const na = Number(sa);
          const nb = Number(sb);
          if (!Number.isNaN(na) && !Number.isNaN(nb)) return (na - nb) * dir;
          return sa.localeCompare(sb) * dir;
        }
        case "date": {
          const da = new Date(a.date).getTime();
          const db = new Date(b.date).getTime();
          if (da !== db) return (da - db) * dir;
          return (a.time || "").localeCompare(b.time || "") * dir;
        }
        case "route": {
          const ra = `${a.pickup} ${a.destination}`.toLowerCase();
          const rb = `${b.pickup} ${b.destination}`.toLowerCase();
          return ra.localeCompare(rb) * dir;
        }
        case "driver":
          return (a.driver?.name || "").localeCompare(b.driver?.name || "") * dir;
        case "status":
          return a.status.localeCompare(b.status) * dir;
        case "vehicle": {
          const va = a.vehicle ? `${a.vehicle.make} ${a.vehicle.model} ${a.vehicle.plateNumber}` : "";
          const vb = b.vehicle ? `${b.vehicle.make} ${b.vehicle.model} ${b.vehicle.plateNumber}` : "";
          return va.localeCompare(vb) * dir;
        }
        case "pax":
          return ((a._count?.passengers ?? 0) - (b._count?.passengers ?? 0)) * dir;
        case "fare":
          return ((a.fare ?? -1) - (b.fare ?? -1)) * dir;
        case "kashaf":
          return ((a.kashafDocuments.length > 0 ? 1 : 0) - (b.kashafDocuments.length > 0 ? 1 : 0)) * dir;
        default:
          return 0;
      }
    });
  }, [rides, sortKey, sortDir]);

  // Confirm dialog state
  const [confirmDelete, setConfirmDelete] = useState<{ type: "ride" | "kashaf"; id: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Mark all completed state
  const [completeAllOpen, setCompleteAllOpen] = useState(false);
  const [completingAll, setCompletingAll] = useState(false);

  // Excel Export state
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportStartDate, setExportStartDate] = useState(() => {
    const d = new Date();
    // Use local date to avoid UTC offset shifting the date
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    return `${y}-${m}-01`;
  });
  const [exportEndDate, setExportEndDate] = useState(() => localDateStr(new Date()));
  const [isExporting, setIsExporting] = useState(false);

  const fetchRides = () => {
    const params = new URLSearchParams();
    if (debouncedSearch) params.set("q", debouncedSearch);
    if (statusFilter) params.set("status", statusFilter);
    fetch(`/api/rides?${params}`)
      .then((r) => r.json())
      .then((data) => setRides(Array.isArray(data) ? data : []))
      .finally(() => setLoading(false));
  };

  useEffect(() => { setPage(1); }, [debouncedSearch, statusFilter]);
  useEffect(() => { fetchRides(); }, [debouncedSearch, statusFilter]);

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      if (confirmDelete.type === "kashaf") {
        const res = await fetch(`/api/documents/${confirmDelete.id}`, { method: "DELETE" });
        if (res.ok) { toast("Kashaf PDF deleted", "success"); fetchRides(); }
      } else {
        const res = await fetch(`/api/rides/${confirmDelete.id}`, { method: "DELETE" });
        if (res.ok) {
          toast("Ride deleted successfully", "success");
          fetchRides();
        } else {
          const err = await res.json();
          toast(err.error || "Failed to delete ride", "error");
        }
      }
    } finally {
      setDeleting(false);
      setConfirmDelete(null);
    }
  };

  const pendingOrActiveCount = useMemo(
    () => rides.filter((r) => r.status === "SCHEDULED" || r.status === "IN_PROGRESS").length,
    [rides]
  );

  const handleCompleteAll = async () => {
    setCompletingAll(true);
    try {
      const res = await fetch("/api/rides", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "complete-all" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to mark rides as completed");
      }
      setRides((prev) =>
        prev.map((r) =>
          r.status === "SCHEDULED" || r.status === "IN_PROGRESS"
            ? { ...r, status: "COMPLETED" }
            : r
        )
      );
      toast(
        data.updatedCount > 0
          ? `Marked ${data.updatedCount} ride(s) as completed!`
          : "All rides are already completed",
        "success"
      );
      setCompleteAllOpen(false);
      fetchRides();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to complete rides", "error");
    } finally {
      setCompletingAll(false);
    }
  };

  const handleExport = async () => {
    if (!exportStartDate || !exportEndDate) {
      toast("Please select both Start Date and End Date", "error");
      return;
    }
    if (exportStartDate > exportEndDate) {
      toast("Start date cannot be after End date", "error");
      return;
    }
    setIsExporting(true);
    try {
      const res = await fetch(`/api/rides/export?startDate=${exportStartDate}&endDate=${exportEndDate}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to export Excel file");
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Rihal_Next_Rides_${exportStartDate}_to_${exportEndDate}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toast("Excel report exported successfully!", "success");
      setExportModalOpen(false);
    } catch (error: any) {
      toast(error?.message || "Failed to export report", "error");
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <AppLayout>
      <PageHeader
        title="Rides"
        description="Manage all transport rides and trips"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading || pendingOrActiveCount === 0}
              onClick={() => setCompleteAllOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-100 hover:text-indigo-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors shadow-sm"
            >
              <CheckCircle2 className="h-4 w-4 text-indigo-600" />
              <span>Mark All Completed</span>
            </button>
            <button
              type="button"
              onClick={() => setExportModalOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-100 hover:text-emerald-800 transition-colors shadow-sm"
            >
              <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
              <span>Export to Excel</span>
            </button>
            <Link href="/rides/new">
              <Button>
                <Plus className="h-4 w-4" /> Create Ride
              </Button>
            </Link>
          </div>
        }
      />

      {/* Filters */}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            className="w-full rounded-lg border border-border bg-card py-2.5 pl-10 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 transition-all"
            placeholder="Search by ride number, pickup, or destination…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          options={[
            { value: "", label: "All Statuses" },
            { value: "SCHEDULED", label: "Pending Approval" },
            { value: "IN_PROGRESS", label: "Approved / Active" },
            { value: "COMPLETED", label: "Completed" },
            { value: "CANCELLED", label: "Cancelled" },
          ]}
          className="sm:w-44"
        />
      </div>

      <Card className="border border-border shadow-sm">
        <CardContent className="p-0">
          {loading ? (
            <div className="flex justify-center py-16">
              <LoadingSpinner />
            </div>
          ) : rides.length === 0 ? (
            <EmptyState
              title="No rides found"
              description={
                search || statusFilter
                  ? "Try adjusting your search or filters"
                  : "Create your first ride to get started"
              }
              icon={<Car className="h-12 w-12" />}
              action={
                <Link href="/rides/new">
                  <Button>
                    <Plus className="h-4 w-4" /> Create Ride
                  </Button>
                </Link>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              {(() => {
                const totalPages = Math.ceil(sortedRides.length / PAGE_SIZE);
                const pageRides = sortedRides.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
                const SortIcon = ({ col }: { col: SortKey }) =>
                  sortKey === col ? (
                    sortDir === "asc" ? (
                      <ArrowUp className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                    ) : (
                      <ArrowDown className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                    )
                  ) : (
                    <ArrowUpDown className="h-3 w-3 opacity-40 group-hover/th:opacity-80" />
                  );

                const thBtnClass =
                  "group/th inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground uppercase tracking-wide hover:text-foreground transition-colors cursor-pointer select-none";

                return (
                  <>
                    {/* Mobile card layout */}
                    <div className="md:hidden divide-y divide-border bg-card">
                      {pageRides.map((ride) => {
                        const kashafDoc = ride.kashafDocuments[0];
                        return (
                          <div key={ride.id} className="p-4 space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  title={ride.rideNumber}
                                  className="font-mono text-xs bg-muted text-foreground px-2 py-0.5 rounded-md font-semibold border border-border"
                                >
                                  #{shortRideNumber(ride.rideNumber)}
                                </span>
                                <span className="text-xs text-muted-foreground font-medium truncate">
                                  {formatDate(ride.date)}{ride.time && ride.time !== "00:00" ? ` • ${ride.time}` : ""}
                                </span>
                              </div>
                              <Badge variant={statusVariant(ride.status)} className="shrink-0">
                                <StatusDot status={statusDot(ride.status)} />
                                {ride.status === "SCHEDULED"
                                  ? "Pending"
                                  : ride.status === "IN_PROGRESS"
                                  ? "Approved"
                                  : ride.status.replace("_", " ")}
                              </Badge>
                            </div>

                            <div className="flex items-center gap-1.5 text-xs text-foreground">
                              <MapPin className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                              <span className="font-semibold truncate">{ride.pickup}</span>
                              <ArrowRight className="h-3 w-3 text-muted-foreground shrink-0" />
                              <span className="text-muted-foreground truncate">{ride.destination}</span>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                              <div className="flex items-center gap-3">
                                <span className="truncate max-w-[130px]">
                                  {ride.driver?.name || <span className="italic">Unassigned</span>}
                                </span>
                                <span className="inline-flex items-center gap-1 bg-muted px-2 py-0.5 rounded-full text-foreground font-semibold">
                                  <Users className="h-3 w-3 text-muted-foreground" />
                                  {ride._count?.passengers ?? 0}
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                {ride.fare != null && (
                                  <span className="font-mono font-semibold text-foreground">
                                    {ride.fare.toLocaleString()} SAR
                                  </span>
                                )}
                                {kashafDoc ? (
                                  <Badge variant="success" className="text-[11px] py-0.5 px-2">
                                    <FileText className="h-3 w-3 mr-1" /> Kashaf
                                  </Badge>
                                ) : (
                                  <Badge variant="default" className="text-[11px] py-0.5 px-2">
                                    No PDF
                                  </Badge>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 pt-1">
                              <Link
                                href={`/rides/${ride.id}/edit`}
                                className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-foreground hover:bg-accent"
                              >
                                <Edit className="h-3.5 w-3.5 text-muted-foreground" /> Edit
                              </Link>
                              <Link
                                href={`/rides/${ride.id}`}
                                className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300"
                              >
                                Open <ArrowRight className="h-3 w-3" />
                              </Link>
                              {kashafDoc && (
                                <a
                                  href={`/api/documents/${kashafDoc.id}?download=1`}
                                  className="inline-flex items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 p-1.5 text-emerald-700"
                                  title="Download Kashaf PDF"
                                >
                                  <Download className="h-3.5 w-3.5" />
                                </a>
                              )}
                              <button
                                type="button"
                                className="inline-flex items-center justify-center rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/40 p-1.5 text-red-500"
                                onClick={() => setConfirmDelete({ type: "ride", id: ride.id })}
                                title="Delete ride"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Desktop table layout */}
                    <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/50">
                    <th className="px-4 py-4 text-left whitespace-nowrap w-24">
                      <button type="button" onClick={() => handleSort("rideNumber")} className={thBtnClass}>
                        Ride # <SortIcon col="rideNumber" />
                      </button>
                    </th>
                    <th className="px-4 py-4 text-left whitespace-nowrap w-28">
                      <button type="button" onClick={() => handleSort("date")} className={thBtnClass}>
                        Date <SortIcon col="date" />
                      </button>
                    </th>
                    <th className="px-4 py-4 text-left w-64">
                      <button type="button" onClick={() => handleSort("route")} className={thBtnClass}>
                        Route <SortIcon col="route" />
                      </button>
                    </th>
                    <th className="px-4 py-4 text-left hidden md:table-cell w-44">
                      <button type="button" onClick={() => handleSort("driver")} className={thBtnClass}>
                        Driver <SortIcon col="driver" />
                      </button>
                    </th>
                    <th className="px-4 py-4 text-left whitespace-nowrap w-36">
                      <button type="button" onClick={() => handleSort("status")} className={thBtnClass}>
                        Status <SortIcon col="status" />
                      </button>
                    </th>
                    <th className="px-4 py-4 text-left hidden lg:table-cell w-40">
                      <button type="button" onClick={() => handleSort("vehicle")} className={thBtnClass}>
                        Vehicle <SortIcon col="vehicle" />
                      </button>
                    </th>
                    <th className="px-4 py-4 text-center w-20">
                      <button type="button" onClick={() => handleSort("pax")} className={thBtnClass}>
                        Pax <SortIcon col="pax" />
                      </button>
                    </th>
                    <th className="px-4 py-4 text-right whitespace-nowrap w-28">
                      <button type="button" onClick={() => handleSort("fare")} className={thBtnClass}>
                        Fare <SortIcon col="fare" />
                      </button>
                    </th>
                    <th className="px-4 py-4 text-left hidden sm:table-cell whitespace-nowrap w-40">
                      <button type="button" onClick={() => handleSort("kashaf")} className={thBtnClass}>
                        Kashaf Document <SortIcon col="kashaf" />
                      </button>
                    </th>
                    <th className="px-4 py-4 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wide sticky right-0 bg-muted/95 backdrop-blur shadow-[-8px_0_12px_-4px_rgba(0,0,0,0.08)] z-10 w-44">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {pageRides.map((ride) => {
                    const kashafDoc = ride.kashafDocuments[0];
                    return (
                      <tr key={ride.id} className="group hover:bg-muted/50 transition-colors">
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <span
                            title={ride.rideNumber}
                            className="font-mono text-xs whitespace-nowrap bg-muted text-foreground px-2.5 py-1 rounded-md font-semibold border border-border inline-block"
                          >
                            {shortRideNumber(ride.rideNumber)}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-muted-foreground whitespace-nowrap font-medium">
                          <div>{formatDate(ride.date)}</div>
                          {ride.time && ride.time !== "00:00" && (
                            <div className="text-[11px] font-mono text-muted-foreground/80 mt-0.5">{ride.time}</div>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-1.5 text-xs text-foreground">
                            <MapPin className="h-3.5 w-3.5 text-indigo-500 shrink-0" />
                            <span className="font-semibold text-foreground truncate" title={ride.pickup}>{ride.pickup}</span>
                            <ArrowRight className="h-3 w-3 text-muted-foreground shrink-0" />
                            <span className="truncate text-muted-foreground" title={ride.destination}>{ride.destination}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 hidden md:table-cell">
                          {ride.driver?.name ? (
                            <div className="flex items-center gap-1.5 text-xs">
                              <div className="h-5 w-5 rounded-full bg-indigo-100 dark:bg-indigo-950/60 flex items-center justify-center text-[10px] font-bold text-indigo-700 dark:text-indigo-300 shrink-0">
                                {ride.driver.name.charAt(0)}
                              </div>
                              <span className="text-muted-foreground truncate" title={ride.driver.name}>
                                {ride.driver.name}
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground italic">Unassigned</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <Badge variant={statusVariant(ride.status)}>
                            <StatusDot status={statusDot(ride.status)} />
                            {ride.status === "SCHEDULED"
                              ? "Pending Approval"
                              : ride.status === "IN_PROGRESS"
                              ? "Approved"
                              : ride.status.replace("_", " ")}
                          </Badge>
                        </td>
                        <td className="px-4 py-3.5 hidden lg:table-cell">
                          {ride.vehicle ? (
                            <div className="text-xs">
                              <p className="font-medium text-foreground truncate max-w-[120px]" title={`${ride.vehicle.make} ${ride.vehicle.model}`}>
                                {ride.vehicle.make} {ride.vehicle.model}
                              </p>
                              <p className="text-[10px] font-mono text-muted-foreground">{ride.vehicle.plateNumber}</p>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground italic">Unassigned</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-center">
                          <div className="inline-flex items-center gap-1 text-xs font-semibold text-foreground bg-muted px-2 py-0.5 rounded-full">
                            <Users className="h-3 w-3 text-muted-foreground" />
                            {ride._count?.passengers ?? 0}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-right whitespace-nowrap">
                          {ride.fare != null ? (
                            <span className="font-mono text-xs font-semibold text-foreground">
                              {ride.fare.toLocaleString()} <span className="text-[10px] font-normal text-muted-foreground">SAR</span>
                            </span>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 hidden sm:table-cell whitespace-nowrap">
                          {kashafDoc ? (
                            <div className="flex items-center gap-1.5">
                              <Badge variant="success" className="text-[11px] py-0.5 px-2">
                                <FileText className="h-3 w-3 mr-1" /> Generated
                              </Badge>
                              <a
                                href={`/api/documents/${kashafDoc.id}?download=1`}
                                className="p-1 rounded text-muted-foreground hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-colors"
                                title="Download PDF"
                              >
                                <Download className="h-3.5 w-3.5" />
                              </a>
                              <button
                                type="button"
                                className="p-1 rounded text-muted-foreground hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                                title="Delete Kashaf PDF"
                                onClick={() => setConfirmDelete({ type: "kashaf", id: kashafDoc.id })}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <Badge variant="default" className="text-[11px] py-0.5 px-2">Pending</Badge>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-right sticky right-0 bg-card group-hover:bg-muted/90 transition-colors shadow-[-8px_0_12px_-4px_rgba(0,0,0,0.08)] z-10">
                          <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                            <Link
                              href={`/rides/${ride.id}/edit`}
                              className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-semibold text-foreground hover:bg-accent hover:text-accent-foreground shadow-sm transition-all"
                            >
                              <Edit className="h-3.5 w-3.5 text-muted-foreground" /> Edit
                            </Link>
                            <Link
                              href={`/rides/${ride.id}`}
                              className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 px-2.5 py-1 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors"
                            >
                              Open <ArrowRight className="h-3 w-3" />
                            </Link>
                            <button
                              type="button"
                              className="inline-flex items-center justify-center rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/40 p-1.5 text-red-500 hover:bg-red-100 dark:hover:bg-red-900/50 transition-colors"
                              onClick={() => setConfirmDelete({ type: "ride", id: ride.id })}
                              title="Delete ride"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
                    </div>
                  {totalPages > 1 && (
                    <div className="flex flex-col sm:flex-row items-center justify-between gap-2 border-t border-border px-4 py-3 bg-card">
                      <p className="text-xs text-muted-foreground">
                        Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, sortedRides.length)} of {sortedRides.length} rides
                      </p>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={page === 1}
                          onClick={() => setPage((p) => p - 1)}
                          className="inline-flex items-center rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted/50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                        >
                          ← Prev
                        </button>
                        {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setPage(p)}
                            className={`inline-flex items-center rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                              p === page
                                ? "border-indigo-500 bg-indigo-600 text-white"
                                : "border-border bg-card text-muted-foreground hover:bg-muted/50"
                            }`}
                          >
                            {p}
                          </button>
                        ))}
                        <button
                          type="button"
                          disabled={page === totalPages}
                          onClick={() => setPage((p) => p + 1)}
                          className="inline-flex items-center rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted/50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                        >
                          Next →
                        </button>
                      </div>
                    </div>
                  )}
                  </>
                );
              })()}
            </div>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={!!confirmDelete}
        onClose={() => !deleting && setConfirmDelete(null)}
        onConfirm={handleConfirmDelete}
        loading={deleting}
        title={confirmDelete?.type === "ride" ? "Delete Ride?" : "Delete Kashaf PDF?"}
        message={
          confirmDelete?.type === "ride"
            ? "This will permanently delete the ride and all associated data. This cannot be undone."
            : "This will permanently delete the generated Kashaf PDF. You can regenerate it later."
        }
      />

      {/* Mark All Rides Completed Modal */}
      <Modal
        open={completeAllOpen}
        onClose={() => !completingAll && setCompleteAllOpen(false)}
        title="Mark All Rides as Completed?"
        size="sm"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <p className="text-sm text-muted-foreground">
              This will mark all <strong className="text-foreground">{pendingOrActiveCount}</strong> pending and approved rides as{" "}
              <strong className="text-emerald-700">Completed</strong>. Cancelled rides will remain unchanged.
            </p>
          </div>
          <div className="flex items-center justify-end gap-2 pt-4 border-t border-border">
            <button
              type="button"
              disabled={completingAll}
              onClick={() => setCompleteAllOpen(false)}
              className="rounded-lg border border-border px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted/50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={completingAll}
              onClick={handleCompleteAll}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors shadow-sm"
            >
              {completingAll ? "Updating…" : "Yes, Mark All Completed"}
            </button>
          </div>
        </div>
      </Modal>

      {/* Export to Excel Date Range Modal */}
      <Modal
        open={exportModalOpen}
        onClose={() => !isExporting && setExportModalOpen(false)}
        title="Export Rides to Excel"
        size="sm"
      >
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Select the date range of rides to export. The downloaded Excel sheet will include Kashaf ID, Date, Destination, Driver, Vehicle, Fare, and Referral with an automated fare total formula.
          </p>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Date From
              </label>
              <input
                type="date"
                value={exportStartDate}
                onChange={(e) => setExportStartDate(e.target.value)}
                className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
              {exportStartDate && (
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  {exportStartDate.split("-").reverse().join("-")}
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Date To
              </label>
              <input
                type="date"
                value={exportEndDate}
                onChange={(e) => setExportEndDate(e.target.value)}
                className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
              {exportEndDate && (
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  {exportEndDate.split("-").reverse().join("-")}
                </p>
              )}
            </div>
          </div>

          {/* Quick presets */}
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] font-medium text-muted-foreground">Quick:</span>
            <button
              type="button"
              onClick={() => {
                const d = localDateStr(new Date());
                setExportStartDate(d);
                setExportEndDate(d);
              }}
              className="rounded border border-border bg-muted/50 px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-accent"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => {
                const end = new Date();
                const start = new Date();
                start.setDate(end.getDate() - 7);
                setExportStartDate(localDateStr(start));
                setExportEndDate(localDateStr(end));
              }}
              className="rounded border border-border bg-muted/50 px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-accent"
            >
              Last 7 Days
            </button>
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                const first = new Date(now.getFullYear(), now.getMonth(), 1);
                setExportStartDate(localDateStr(first));
                setExportEndDate(localDateStr(now));
              }}
              className="rounded border border-border bg-muted/50 px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-accent"
            >
              This Month
            </button>
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                const end = new Date(now.getFullYear(), now.getMonth(), 0);
                const start = new Date(end.getFullYear(), end.getMonth(), 1);
                setExportStartDate(localDateStr(start));
                setExportEndDate(localDateStr(end));
              }}
              className="rounded border border-border bg-muted/50 px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-accent"
            >
              Last Month
            </button>
          </div>

          <div className="flex items-center justify-end gap-2 pt-4 border-t border-border">
            <button
              type="button"
              disabled={isExporting}
              onClick={() => setExportModalOpen(false)}
              className="rounded-lg border border-border px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted/50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isExporting}
              onClick={handleExport}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors shadow-sm"
            >
              {isExporting ? (
                <>
                  <LoadingSpinner />
                  <span>Exporting…</span>
                </>
              ) : (
                <>
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>Export Excel</span>
                </>
              )}
            </button>
          </div>
        </div>
      </Modal>
    </AppLayout>
  );
}
