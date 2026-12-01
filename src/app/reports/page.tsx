"use client";

import { useEffect, useMemo, useState } from "react";
import { AppLayout } from "@/components/layout/app-layout";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  Car,
  Users,
  FileText,
  Download,
  CheckCircle2,
  Clock,
  XCircle,
  TrendingUp,
  Loader2,
  SlidersHorizontal,
  Calendar,
  ArrowUpRight,
  ArrowRight,
  FileSpreadsheet,
  Wallet,
  UserCheck,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import {
  CheckCircleIcon,
  SpinnerGapIcon,
  StatusWarningIcon,
  ClockIcon as TallieClockIcon,
} from "@/components/watermelon/tallie-dashboard/components/tallie/icons";
import Link from "next/link";

interface DashboardStats {
  totalRides: number;
  completedRides: number;
  upcomingRides: number;
  todayRides: number;
  totalDrivers: number;
  totalVehicles: number;
  totalPassengers: number;
  kashafDocuments: number;
  todayRidesList: Array<{
    id: string;
    rideNumber: string;
    time: string;
    pickup: string;
    destination: string;
    status: string;
    driver: { name: string } | null;
    vehicle: { make: string; model: string; plateNumber: string } | null;
    kashafDocuments: Array<{ id: string }>;
    _count: { passengers: number };
  }>;
}

interface DriverReportRow {
  driverId: string;
  name: string;
  phone: string | null;
  status: string;
  totalRides: number;
  completedRides: number;
  inProgressRides: number;
  scheduledRides: number;
  cancelledRides: number;
  totalPassengers: number;
  totalFare: number;
  completedFare: number;
}

interface DriverReportData {
  drivers: DriverReportRow[];
  totals: {
    totalDrivers: number;
    totalRides: number;
    completedRides: number;
    inProgressRides: number;
    scheduledRides: number;
    cancelledRides: number;
    totalPassengers: number;
    totalFare: number;
    completedFare: number;
    unassignedRides: number;
    unassignedFare: number;
  };
}

type ReportTab = "operations" | "drivers";
type DriverSortKey = "name" | "totalRides" | "completedRides" | "totalFare";

const tableHeadClassName =
  "h-12.5 bg-zinc-50 text-sm font-medium tracking-tight text-muted-foreground dark:bg-card";

function StatusBadge({ status }: { status: string }) {
  switch (status) {
    case "COMPLETED":
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-(--status-completed)">
          <CheckCircleIcon className="size-3.5" /> Completed
        </span>
      );
    case "IN_PROGRESS":
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-(--status-processing)">
          <SpinnerGapIcon className="size-3.5 animate-spin" /> In Progress
        </span>
      );
    case "CANCELLED":
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-(--status-exception)">
          <StatusWarningIcon className="size-3.5" /> Cancelled
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-600">
          <TallieClockIcon className="size-3.5" /> Scheduled
        </span>
      );
  }
}

// Mini bar chart using CSS
function MiniBarChart({
  data,
  max,
  color = "bg-foreground",
}: {
  data: { label: string; value: number }[];
  max: number;
  color?: string;
}) {
  return (
    <div className="flex h-20 items-end gap-1">
      {data.map((d, i) => {
        const pct = max > 0 ? Math.round((d.value / max) * 100) : 0;
        return (
          <div key={i} className="group relative flex flex-1 flex-col items-center gap-1">
            <div
              className={cn("w-full rounded-t transition-all", color)}
              style={{ height: `${Math.max(pct, 4)}%` }}
            />
            <span className="text-[9px] text-muted-foreground">{d.label}</span>
            {/* Tooltip */}
            <div className="absolute -top-7 left-1/2 -translate-x-1/2 hidden group-hover:block z-10">
              <span className="rounded bg-foreground px-1.5 py-0.5 text-[10px] text-background whitespace-nowrap">
                {d.value}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Donut chart using SVG
function DonutChart({
  segments,
}: {
  segments: { label: string; value: number; color: string }[];
}) {
  const total = segments.reduce((s, seg) => s + seg.value, 0);
  if (total === 0) {
    return (
      <div className="flex h-28 items-center justify-center text-xs text-muted-foreground">
        No data yet
      </div>
    );
  }
  const r = 40;
  const cx = 50;
  const cy = 50;
  const circumference = 2 * Math.PI * r;
  let cumulativePercent = 0;

  return (
    <div className="flex items-center gap-4">
      <svg viewBox="0 0 100 100" className="size-28 -rotate-90">
        {segments.map((seg, i) => {
          if (seg.value === 0) return null;
          const percent = seg.value / total;
          const strokeDasharray = `${percent * circumference} ${circumference}`;
          const strokeDashoffset = -cumulativePercent * circumference;
          cumulativePercent += percent;
          return (
            <circle
              key={i}
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              stroke={seg.color}
              strokeWidth="18"
              strokeDasharray={strokeDasharray}
              strokeDashoffset={strokeDashoffset}
            />
          );
        })}
        {/* Center hole */}
        <circle cx={cx} cy={cy} r="30" fill="var(--color-background, #fff)" />
      </svg>
      <div className="flex flex-col gap-1.5">
        {segments.map((seg, i) => (
          <div key={i} className="flex items-center gap-2 text-xs">
            <span className="size-2 rounded-full shrink-0" style={{ background: seg.color }} />
            <span className="text-muted-foreground">{seg.label}</span>
            <span className="font-semibold text-foreground ml-auto pl-2">{seg.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function ReportsPage() {
  const [reportTab, setReportTab] = useState<ReportTab>("operations");
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [driverReport, setDriverReport] = useState<DriverReportData | null>(null);
  const [driverLoading, setDriverLoading] = useState(false);
  const [driverAllTime, setDriverAllTime] = useState(true);
  const [selectedDriverId, setSelectedDriverId] = useState<string>("ALL");
  const [driverSortKey, setDriverSortKey] = useState<DriverSortKey>("totalFare");
  const [driverSortDir, setDriverSortDir] = useState<"asc" | "desc">("desc");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [exporting, setExporting] = useState(false);

  // Date range for Excel export — default: last 30 days
  const today = new Date().toISOString().slice(0, 10);
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const [startDate, setStartDate] = useState(thirtyDaysAgo);
  const [endDate, setEndDate] = useState(today);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch("/api/dashboard")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) {
          setStats(data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (reportTab !== "drivers") return;
    let active = true;
    setDriverLoading(true);
    const params = new URLSearchParams();
    if (!driverAllTime && startDate && endDate) {
      params.set("startDate", startDate);
      params.set("endDate", endDate);
    }
    fetch(`/api/reports/drivers?${params}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data && Array.isArray(data.drivers)) {
          setDriverReport(data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setDriverLoading(false);
      });
    return () => { active = false; };
  }, [reportTab, driverAllTime, startDate, endDate]);

  const handleDriverSort = (key: DriverSortKey) => {
    if (driverSortKey === key) {
      setDriverSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setDriverSortKey(key);
      setDriverSortDir(key === "name" ? "asc" : "desc");
    }
  };

  const sortedDriverRows = useMemo(() => {
    const rows = (driverReport?.drivers ?? []).filter(
      (r) => selectedDriverId === "ALL" || r.driverId === selectedDriverId
    );
    const dir = driverSortDir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      if (driverSortKey === "name") return a.name.localeCompare(b.name) * dir;
      return (a[driverSortKey] - b[driverSortKey]) * dir;
    });
  }, [driverReport, selectedDriverId, driverSortKey, driverSortDir]);

  const filteredDriverTotals = useMemo(() => {
    return sortedDriverRows.reduce(
      (acc, row) => {
        acc.totalRides += row.totalRides;
        acc.completedRides += row.completedRides;
        acc.inProgressRides += row.inProgressRides;
        acc.scheduledRides += row.scheduledRides;
        acc.cancelledRides += row.cancelledRides;
        acc.totalFare += row.totalFare;
        acc.completedFare += row.completedFare;
        return acc;
      },
      {
        totalDrivers: sortedDriverRows.length,
        totalRides: 0,
        completedRides: 0,
        inProgressRides: 0,
        scheduledRides: 0,
        cancelledRides: 0,
        totalFare: 0,
        completedFare: 0,
      }
    );
  }, [sortedDriverRows]);

  const rides = stats?.todayRidesList ?? [];

  const filteredRides = useMemo(() => {
    if (statusFilter === "ALL") return rides;
    return rides.filter((r) => r.status === statusFilter);
  }, [rides, statusFilter]);

  // Computed analytics
  const completionRate =
    (stats?.totalRides ?? 0) > 0
      ? Math.round(((stats?.completedRides ?? 0) / (stats?.totalRides ?? 1)) * 100)
      : 0;

  const kashafCoverage =
    (stats?.totalRides ?? 0) > 0
      ? Math.round(((stats?.kashafDocuments ?? 0) / (stats?.totalRides ?? 1)) * 100)
      : 0;

  // Status breakdown for donut chart
  const statusSegments = [
    {
      label: "Completed",
      value: stats?.completedRides ?? 0,
      color: "var(--status-completed, #16a34a)",
    },
    {
      label: "Upcoming",
      value: stats?.upcomingRides ?? 0,
      color: "var(--status-processing, #2762ea)",
    },
    {
      label: "Today",
      value: stats?.todayRides ?? 0,
      color: "#f59e0b",
    },
  ];

  // Mini bar: today's rides by status
  const todayStatusCounts = useMemo(() => {
    const c = { SCHEDULED: 0, IN_PROGRESS: 0, COMPLETED: 0, CANCELLED: 0 };
    rides.forEach((r) => {
      if (r.status in c) c[r.status as keyof typeof c]++;
    });
    return [
      { label: "Sched.", value: c.SCHEDULED },
      { label: "Active", value: c.IN_PROGRESS },
      { label: "Done", value: c.COMPLETED },
      { label: "Canc.", value: c.CANCELLED },
    ];
  }, [rides]);
  const barMax = Math.max(...todayStatusCounts.map((d) => d.value), 1);

  async function handleExportExcel() {
    if (!startDate || !endDate) return;
    setExporting(true);
    try {
      const url = `/api/rides/export?startDate=${startDate}&endDate=${endDate}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error("Export failed");
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `Rihal_Rides_${startDate}_to_${endDate}.xlsx`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch {
      alert("Export failed. Please try again.");
    } finally {
      setExporting(false);
    }
  }

  const activeFilterLabel =
    statusFilter === "ALL"
      ? "All statuses"
      : statusFilter.replace("_", " ").charAt(0) +
        statusFilter.replace("_", " ").slice(1).toLowerCase();

  return (
    <AppLayout>
      <div className="flex flex-col gap-9">
        {/* Page Header */}
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="flex flex-col gap-2">
            <div className="inline-flex w-fit items-center rounded-lg border border-border bg-muted/60 p-1">
              <button
                type="button"
                onClick={() => setReportTab("operations")}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs font-medium transition-all cursor-pointer",
                  reportTab === "operations"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                Operations Report
              </button>
              <button
                type="button"
                onClick={() => setReportTab("drivers")}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs font-medium transition-all cursor-pointer",
                  reportTab === "drivers"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                Drivers Report
              </button>
            </div>
            <h1 className="font-serif text-3xl leading-snug tracking-tight text-foreground">
              {reportTab === "operations" ? "Operations Report" : "Drivers Report"}
            </h1>
            <p className="text-base text-muted-foreground">
              {reportTab === "operations"
                ? "Fleet performance, ride analytics, and Kashaf coverage at a glance"
                : "Active driver ride counts and pickup fare breakdown (individual & total)"}
            </p>
          </div>

          {/* Date Range & Excel Export */}
          <div className="flex flex-wrap items-end gap-2.5">
            {reportTab === "drivers" && (
              <>
                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                    Driver
                  </label>
                  <select
                    value={selectedDriverId}
                    onChange={(e) => setSelectedDriverId(e.target.value)}
                    className="h-8.5 rounded-lg border border-input bg-background px-3 text-sm text-foreground shadow-xs outline-none focus:border-ring focus:ring-[3px] focus:ring-ring/50"
                  >
                    <option value="ALL">All Active Drivers</option>
                    {(driverReport?.drivers ?? []).map((d) => (
                      <option key={d.driverId} value={d.driverId}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => setDriverAllTime((prev) => !prev)}
                  className={cn(
                    "h-8.5 rounded-lg border px-3 text-xs font-medium transition-colors cursor-pointer",
                    driverAllTime
                      ? "border-foreground bg-foreground text-background"
                      : "border-input bg-background text-muted-foreground hover:text-foreground"
                  )}
                >
                  {driverAllTime ? "All Time" : "Date Range"}
                </button>
              </>
            )}
            <div className="flex flex-col gap-1">
              <label className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                From
              </label>
              <input
                type="date"
                value={startDate}
                max={endDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  if (reportTab === "drivers") setDriverAllTime(false);
                }}
                className="h-8.5 rounded-lg border border-input bg-background px-3 text-sm text-foreground shadow-xs outline-none focus:border-ring focus:ring-[3px] focus:ring-ring/50"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                To
              </label>
              <input
                type="date"
                value={endDate}
                min={startDate}
                max={today}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  if (reportTab === "drivers") setDriverAllTime(false);
                }}
                className="h-8.5 rounded-lg border border-input bg-background px-3 text-sm text-foreground shadow-xs outline-none focus:border-ring focus:ring-[3px] focus:ring-ring/50"
              />
            </div>
            <Button
              variant="default"
              className="h-8.5 gap-1.5 rounded-lg px-3.5 shadow-xs self-end"
              disabled={exporting || !startDate || !endDate}
              onClick={handleExportExcel}
            >
              {exporting ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <FileSpreadsheet className="size-3.5" />
              )}
              Export Excel
            </Button>
          </div>
        </div>

        {reportTab === "drivers" ? (
          <>
            {/* Drivers Summary KPI Cards */}
            <div className="grid gap-3 sm:grid-cols-3">
              {[
                {
                  label: selectedDriverId === "ALL" ? "Active Drivers" : "Selected Driver",
                  value:
                    selectedDriverId === "ALL"
                      ? filteredDriverTotals.totalDrivers
                      : sortedDriverRows[0]?.name || "—",
                  icon: Users,
                  sub:
                    selectedDriverId === "ALL"
                      ? `${sortedDriverRows.filter((d) => d.totalRides > 0).length} with assigned rides`
                      : sortedDriverRows[0]?.phone || "Active driver",
                },
                {
                  label: "Assigned Rides",
                  value: filteredDriverTotals.totalRides,
                  icon: Car,
                  sub: `${filteredDriverTotals.completedRides} completed • ${filteredDriverTotals.inProgressRides} active`,
                },
                {
                  label: "Total Pickup Fare",
                  value: `${filteredDriverTotals.totalFare.toLocaleString()} SAR`,
                  icon: Wallet,
                  sub: `${filteredDriverTotals.completedFare.toLocaleString()} SAR completed`,
                },
              ].map((card) => {
                const Icon = card.icon;
                return (
                  <div
                    key={card.label}
                    className="flex h-36 flex-col justify-between rounded-xl border border-border bg-zinc-50 p-4 dark:bg-card"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Icon className="size-4.5 text-muted-foreground" />
                        <span className="text-sm font-medium tracking-tight text-foreground">
                          {card.label}
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <p className="text-3xl font-medium leading-none tracking-tight text-foreground truncate">
                        {driverLoading ? (
                          <span className="inline-block h-8 w-24 animate-pulse rounded bg-muted" />
                        ) : (
                          card.value
                        )}
                      </p>
                      <span className="text-xs text-muted-foreground">{card.sub}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Individual Driver Breakdown + Grand Total */}
            <section className="flex flex-col gap-4">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <h2 className="text-lg font-medium tracking-tight text-foreground">
                    Driver Fare &amp; Ride Breakdown
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {driverAllTime
                      ? "All-time rides and pickup fare per active driver (excluding cancelled rides from fare)"
                      : `Showing rides from ${startDate} to ${endDate}`}
                  </p>
                </div>
                {selectedDriverId === "ALL" && (driverReport?.totals.unassignedRides ?? 0) > 0 && (
                  <span className="text-xs text-muted-foreground">
                    Unassigned rides: {driverReport?.totals.unassignedRides} ({(driverReport?.totals.unassignedFare ?? 0).toLocaleString()} SAR)
                  </span>
                )}
              </div>

              <div className="overflow-hidden rounded-xl border border-border bg-background shadow-xs dark:bg-card">
                <Table>
                  <TableHeader>
                    <TableRow className="border-b border-border hover:bg-transparent">
                      {(
                        [
                          { key: "name", label: "Driver", align: "text-left" },
                          { key: "totalRides", label: "Total Rides", align: "text-center" },
                          { key: "completedRides", label: "Completed", align: "text-center" },
                        ] as const
                      ).map((col) => (
                        <TableHead key={col.key} className={cn(tableHeadClassName, "px-4", col.align)}>
                          <button
                            type="button"
                            onClick={() => handleDriverSort(col.key)}
                            className="inline-flex items-center gap-1 font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            {col.label}
                            {driverSortKey === col.key ? (
                              driverSortDir === "asc" ? (
                                <ArrowUp className="size-3.5 text-foreground" />
                              ) : (
                                <ArrowDown className="size-3.5 text-foreground" />
                              )
                            ) : (
                              <ArrowUpDown className="size-3 opacity-40" />
                            )}
                          </button>
                        </TableHead>
                      ))}
                      <TableHead className={cn(tableHeadClassName, "px-3 text-center hidden md:table-cell")}>
                        Active / Sched.
                      </TableHead>
                      <TableHead className={cn(tableHeadClassName, "px-4 text-right")}>
                        <button
                          type="button"
                          onClick={() => handleDriverSort("totalFare")}
                          className="inline-flex items-center gap-1 font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          Total Fare
                          {driverSortKey === "totalFare" ? (
                            driverSortDir === "asc" ? (
                              <ArrowUp className="size-3.5 text-foreground" />
                            ) : (
                              <ArrowDown className="size-3.5 text-foreground" />
                            )
                          ) : (
                            <ArrowUpDown className="size-3 opacity-40" />
                          )}
                        </button>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {driverLoading ? (
                      <TableRow>
                        <TableCell colSpan={5} className="h-32 text-center">
                          <SpinnerGapIcon className="mx-auto size-6 animate-spin text-muted-foreground" />
                        </TableCell>
                      </TableRow>
                    ) : sortedDriverRows.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="h-32 text-center text-sm text-muted-foreground">
                          No active drivers found.
                        </TableCell>
                      </TableRow>
                    ) : (
                      <>
                        {sortedDriverRows.map((row) => (
                          <TableRow key={row.driverId} className="h-15 border-b border-border/60 hover:bg-muted/40">
                            <TableCell className="px-4 py-3">
                              <Link href={`/drivers/${row.driverId}`} className="flex items-center gap-2.5 group">
                                <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                                  {row.name.charAt(0).toUpperCase()}
                                </div>
                                <div>
                                  <p className="text-sm font-medium text-foreground group-hover:underline">
                                    {row.name}
                                  </p>
                                  <p className="text-xs text-muted-foreground">
                                    {row.phone || "No phone"}
                                  </p>
                                </div>
                              </Link>
                            </TableCell>
                            <TableCell className="px-4 py-3 text-center font-mono text-sm font-semibold text-foreground">
                              {row.totalRides}
                            </TableCell>
                            <TableCell className="px-4 py-3 text-center font-mono text-sm text-(--status-completed)">
                              {row.completedRides}
                            </TableCell>
                            <TableCell className="px-3 py-3 text-center text-xs text-muted-foreground hidden md:table-cell">
                              {row.inProgressRides} active • {row.scheduledRides} sched
                              {row.cancelledRides > 0 ? ` • ${row.cancelledRides} canc` : ""}
                            </TableCell>
                            <TableCell className="px-4 py-3 text-right">
                              <div className="font-mono text-sm font-semibold text-foreground">
                                {row.totalFare.toLocaleString()} <span className="text-xs font-normal text-muted-foreground">SAR</span>
                              </div>
                              {row.totalRides > 0 && (
                                <div className="text-[11px] text-muted-foreground">
                                  avg {Math.round(row.totalFare / row.totalRides).toLocaleString()} SAR/ride
                                </div>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                        {/* Grand Total Row */}
                        <TableRow className="h-14 bg-zinc-50/90 font-semibold dark:bg-muted/30">
                          <TableCell className="px-4 py-3 text-sm font-semibold text-foreground">
                            {selectedDriverId === "ALL"
                              ? `Total (${filteredDriverTotals.totalDrivers} Active Drivers)`
                              : `Total (${sortedDriverRows[0]?.name || "Driver"})`}
                          </TableCell>
                          <TableCell className="px-4 py-3 text-center font-mono text-sm font-bold text-foreground">
                            {filteredDriverTotals.totalRides}
                          </TableCell>
                          <TableCell className="px-4 py-3 text-center font-mono text-sm font-bold text-(--status-completed)">
                            {filteredDriverTotals.completedRides}
                          </TableCell>
                          <TableCell className="px-3 py-3 text-center text-xs text-muted-foreground hidden md:table-cell">
                            {filteredDriverTotals.inProgressRides} active • {filteredDriverTotals.scheduledRides} sched
                          </TableCell>
                          <TableCell className="px-4 py-3 text-right font-mono text-base font-bold text-foreground">
                            {filteredDriverTotals.totalFare.toLocaleString()} <span className="text-xs font-medium text-muted-foreground">SAR</span>
                          </TableCell>
                        </TableRow>
                      </>
                    )}
                  </TableBody>
                </Table>
              </div>
            </section>
          </>
        ) : (
          <>

        {/* KPI Metric Cards */}
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            {
              label: "Total Rides",
              value: stats?.totalRides ?? 0,
              icon: Car,
              trend: `${stats?.todayRides ?? 0} today`,
              trendUp: (stats?.todayRides ?? 0) > 0,
              href: "/rides",
            },
            {
              label: "Completion Rate",
              value: `${completionRate}%`,
              icon: CheckCircle2,
              trend: `${stats?.completedRides ?? 0} completed`,
              trendUp: completionRate > 70,
              href: "/rides",
            },
            {
              label: "Active Drivers",
              value: stats?.totalDrivers ?? 0,
              icon: Users,
              trend: `${stats?.totalVehicles ?? 0} vehicles`,
              trendUp: (stats?.totalDrivers ?? 0) > 0,
              href: "/drivers",
            },
            {
              label: "Kashaf Coverage",
              value: `${kashafCoverage}%`,
              icon: FileText,
              trend: `${stats?.kashafDocuments ?? 0} generated`,
              trendUp: kashafCoverage > 80,
              href: "/documents",
            },
          ].map((metric) => {
            const Icon = metric.icon;
            return (
              <Link
                key={metric.label}
                href={metric.href}
                className="group flex h-36 flex-col justify-between rounded-xl border border-border bg-zinc-50 p-4 transition-colors hover:bg-muted/60 dark:bg-card"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Icon className="size-4.5 text-muted-foreground" />
                    <span className="text-sm font-medium tracking-tight text-foreground">
                      {metric.label}
                    </span>
                  </div>
                  <ArrowUpRight className="size-4 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground" />
                </div>
                <div className="flex flex-col gap-1.5">
                  <p className="text-3xl font-medium leading-none tracking-tight text-foreground">
                    {loading ? (
                      <span className="inline-block h-8 w-16 animate-pulse rounded bg-muted" />
                    ) : (
                      metric.value
                    )}
                  </p>
                  <div className="flex items-center gap-1 text-xs">
                    {metric.trendUp ? (
                      <TrendingUp className="size-3.5 text-(--trend)" />
                    ) : (
                      <ArrowUpRight className="size-3.5 text-muted-foreground" />
                    )}
                    <span className="font-medium text-foreground">{metric.trend}</span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>

        {/* Analytics Row */}
        <div className="grid gap-4 lg:grid-cols-3">
          {/* Fleet Summary */}
          <div className="flex flex-col gap-4 rounded-xl border border-border bg-zinc-50 p-5 dark:bg-card">
            <div>
              <h2 className="text-base font-medium tracking-tight text-foreground">Fleet Summary</h2>
              <p className="text-xs text-muted-foreground">Registered resources</p>
            </div>
            <div className="flex flex-col gap-3">
              {[
                { label: "Drivers", value: stats?.totalDrivers ?? 0, icon: Users, color: "text-(--status-processing)" },
                { label: "Vehicles", value: stats?.totalVehicles ?? 0, icon: Car, color: "text-(--status-completed)" },
                { label: "Passengers", value: stats?.totalPassengers ?? 0, icon: Users, color: "text-amber-600" },
                { label: "Kashaf Docs", value: stats?.kashafDocuments ?? 0, icon: FileText, color: "text-(--source-oracle)" },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.label} className="flex items-center justify-between rounded-lg border border-border bg-background px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <Icon className={cn("size-4", item.color)} />
                      <span className="text-sm font-medium text-foreground">{item.label}</span>
                    </div>
                    <span className="text-sm font-semibold text-foreground">
                      {loading ? "—" : item.value}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Ride Status Donut */}
          <div className="flex flex-col gap-4 rounded-xl border border-border bg-zinc-50 p-5 dark:bg-card">
            <div>
              <h2 className="text-base font-medium tracking-tight text-foreground">Ride Breakdown</h2>
              <p className="text-xs text-muted-foreground">Status distribution</p>
            </div>
            {loading ? (
              <div className="flex h-28 items-center justify-center">
                <SpinnerGapIcon className="size-6 animate-spin text-muted-foreground" />
              </div>
            ) : (
              <DonutChart segments={statusSegments} />
            )}
          </div>

          {/* Today's Bar Chart */}
          <div className="flex flex-col gap-4 rounded-xl border border-border bg-zinc-50 p-5 dark:bg-card">
            <div>
              <h2 className="text-base font-medium tracking-tight text-foreground">
                Today&apos;s Activity
              </h2>
              <p className="text-xs text-muted-foreground">
                {stats?.todayRides ?? 0} ride{(stats?.todayRides ?? 0) !== 1 ? "s" : ""} today
              </p>
            </div>
            {loading ? (
              <div className="flex h-20 items-end gap-1">
                {[70, 40, 90, 25].map((h, i) => (
                  <div
                    key={i}
                    className="flex-1 animate-pulse rounded-t bg-muted"
                    style={{ height: `${h}%` }}
                  />
                ))}
              </div>
            ) : (
              <MiniBarChart
                data={todayStatusCounts}
                max={barMax}
                color="bg-foreground/80"
              />
            )}

            <div className="mt-auto rounded-lg border border-border bg-background px-3 py-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">Completion rate</span>
                <span className="font-semibold text-foreground">{completionRate}%</span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-foreground transition-all"
                  style={{ width: `${completionRate}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Today's Rides Table */}
        <section className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-medium tracking-tight text-foreground">
                  Today&apos;s Rides
                </h2>
                <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                  {filteredRides.length}
                </span>
              </div>
              <p className="text-sm text-muted-foreground">
                {new Date().toLocaleDateString("en-US", {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                })}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <DropdownMenu>
                <DropdownMenuTrigger
                  type="button"
                  className={buttonVariants({
                    variant: "outline",
                    className: "h-8.5 gap-1.5 rounded-lg px-3.5 shadow-xs",
                  })}
                >
                  {statusFilter === "ALL" ? "Filter" : activeFilterLabel}
                  <SlidersHorizontal className="size-3.5" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="tallie-dashboard w-48">
                  <DropdownMenuRadioGroup value={statusFilter} onValueChange={setStatusFilter}>
                    {["ALL", "SCHEDULED", "IN_PROGRESS", "COMPLETED", "CANCELLED"].map((v) => (
                      <DropdownMenuRadioItem key={v} value={v}>
                        {v === "ALL" ? "All statuses" : v.replace("_", " ")}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>

              <Link
                href="/rides"
                className={buttonVariants({
                  variant: "outline",
                  className: "h-8.5 gap-1.5 rounded-lg px-3.5 shadow-xs",
                })}
              >
                All rides <ArrowRight className="size-3.5" />
              </Link>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-border bg-zinc-50/40 dark:bg-card/40">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className={cn(tableHeadClassName, "px-4")}>Ride</TableHead>
                  <TableHead className={cn(tableHeadClassName, "px-3")}>Route</TableHead>
                  <TableHead className={cn(tableHeadClassName, "hidden px-3 md:table-cell")}>Driver</TableHead>
                  <TableHead className={cn(tableHeadClassName, "hidden px-3 lg:table-cell")}>Vehicle</TableHead>
                  <TableHead className={cn(tableHeadClassName, "px-3")}>Status</TableHead>
                  <TableHead className={cn(tableHeadClassName, "px-4 text-right")}>Pax / Kashaf</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={6} className="h-28 text-center">
                      <div className="flex flex-col items-center gap-2">
                        <SpinnerGapIcon className="size-6 animate-spin text-muted-foreground" />
                        <p className="text-sm text-muted-foreground">Loading…</p>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : filteredRides.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={6} className="h-28 text-center">
                      <div className="flex flex-col items-center gap-2">
                        <Calendar className="size-7 text-muted-foreground/40" />
                        <p className="text-sm font-medium text-foreground">No rides today</p>
                        <Link href="/rides/new" className="text-xs text-muted-foreground underline underline-offset-4">
                          Create a ride
                        </Link>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredRides.map((ride) => {
                    const hasKashaf = ride.kashafDocuments.length > 0;
                    const kashafId = ride.kashafDocuments[0]?.id;
                    return (
                      <TableRow
                        key={ride.id}
                        className="h-16 bg-background transition-colors hover:bg-muted/50"
                      >
                        <TableCell className="px-4 py-3.5">
                          <div className="flex flex-col gap-0.5">
                            <span className="font-mono text-xs font-medium text-foreground">
                              {ride.rideNumber}
                            </span>
                            <span className="text-[11px] text-muted-foreground">
                              {ride.time || "—"}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="px-3 py-3.5">
                          <div className="flex max-w-[200px] items-center gap-1 text-xs font-medium text-foreground">
                            <span className="truncate">{ride.pickup}</span>
                            <ArrowRight className="size-3 shrink-0 text-muted-foreground" />
                            <span className="truncate">{ride.destination}</span>
                          </div>
                        </TableCell>
                        <TableCell className="hidden px-3 py-3.5 md:table-cell">
                          <span className="text-xs font-medium text-foreground">
                            {ride.driver?.name ?? (
                              <span className="italic text-muted-foreground">Unassigned</span>
                            )}
                          </span>
                        </TableCell>
                        <TableCell className="hidden px-3 py-3.5 lg:table-cell">
                          <span className="font-mono text-xs text-muted-foreground">
                            {ride.vehicle?.plateNumber ?? "—"}
                          </span>
                        </TableCell>
                        <TableCell className="px-3 py-3.5">
                          <StatusBadge status={ride.status} />
                        </TableCell>
                        <TableCell className="px-4 py-3.5 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <span className="inline-flex items-center gap-1 rounded bg-(--source-sharepoint)/15 px-2 py-0.5 text-xs font-medium text-(--source-sharepoint)">
                              {ride._count.passengers} pax
                            </span>
                            {hasKashaf && kashafId ? (
                              <a
                                href={`/api/documents/${kashafId}?download=1`}
                                className={buttonVariants({
                                  variant: "outline",
                                  size: "xs",
                                  className: "h-7 gap-1 rounded-md px-2 text-xs",
                                })}
                              >
                                <Download className="size-3" /> PDF
                              </a>
                            ) : (
                              <span className="text-xs italic text-muted-foreground">No PDF</span>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </section>

        {/* Footer Note */}
        <div className="rounded-xl border border-border bg-zinc-50/60 px-5 py-4 text-sm text-muted-foreground dark:bg-card/40">
          <p>
            <span className="font-medium text-foreground">Note: </span>
            Historical Kashaf documents keep a snapshot of driver, vehicle, company, and passenger
            details at generation time. Later profile changes do not alter previously generated PDFs.
            Use the{" "}
            <span className="font-medium text-foreground">Export Excel</span> button above to
            download a full ride log for any date range.
          </p>
        </div>
          </>
        )}
      </div>
    </AppLayout>
  );
}
