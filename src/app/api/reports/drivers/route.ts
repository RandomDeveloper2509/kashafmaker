import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const startDate = searchParams.get("startDate");
  const endDate = searchParams.get("endDate");

  const dateFilter: { gte?: Date; lte?: Date } = {};
  if (startDate) {
    const start = new Date(startDate);
    if (!Number.isNaN(start.getTime())) {
      start.setHours(0, 0, 0, 0);
      dateFilter.gte = start;
    }
  }
  if (endDate) {
    const end = new Date(endDate);
    if (!Number.isNaN(end.getTime())) {
      end.setHours(23, 59, 59, 999);
      dateFilter.lte = end;
    }
  }

  const [drivers, rides] = await Promise.all([
    prisma.driver.findMany({
      where: { status: "ACTIVE" },
      select: {
        id: true,
        name: true,
        phone: true,
        status: true,
      },
      orderBy: { name: "asc" },
    }),
    prisma.ride.findMany({
      where: Object.keys(dateFilter).length > 0 ? { date: dateFilter } : undefined,
      select: {
        id: true,
        driverId: true,
        status: true,
        fare: true,
        _count: { select: { passengers: true } },
      },
    }),
  ]);

  const byDriver = new Map<
    string,
    {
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
  >();

  for (const d of drivers) {
    byDriver.set(d.id, {
      driverId: d.id,
      name: d.name,
      phone: d.phone,
      status: d.status,
      totalRides: 0,
      completedRides: 0,
      inProgressRides: 0,
      scheduledRides: 0,
      cancelledRides: 0,
      totalPassengers: 0,
      totalFare: 0,
      completedFare: 0,
    });
  }

  let unassignedRides = 0;
  let unassignedFare = 0;

  for (const ride of rides) {
    const fare = typeof ride.fare === "number" && !Number.isNaN(ride.fare) ? ride.fare : 0;
    const pax = ride._count?.passengers ?? 0;

    if (!ride.driverId || !byDriver.has(ride.driverId)) {
      unassignedRides++;
      if (ride.status !== "CANCELLED") unassignedFare += fare;
      continue;
    }

    const entry = byDriver.get(ride.driverId)!;
    entry.totalRides++;
    entry.totalPassengers += pax;

    if (ride.status === "COMPLETED") {
      entry.completedRides++;
      entry.completedFare += fare;
      entry.totalFare += fare;
    } else if (ride.status === "IN_PROGRESS") {
      entry.inProgressRides++;
      entry.totalFare += fare;
    } else if (ride.status === "SCHEDULED") {
      entry.scheduledRides++;
      entry.totalFare += fare;
    } else if (ride.status === "CANCELLED") {
      entry.cancelledRides++;
    }
  }

  const driverRows = Array.from(byDriver.values()).sort(
    (a, b) => b.totalFare - a.totalFare || b.totalRides - a.totalRides
  );

  const totals = driverRows.reduce(
    (acc, row) => {
      acc.totalRides += row.totalRides;
      acc.completedRides += row.completedRides;
      acc.inProgressRides += row.inProgressRides;
      acc.scheduledRides += row.scheduledRides;
      acc.cancelledRides += row.cancelledRides;
      acc.totalPassengers += row.totalPassengers;
      acc.totalFare += row.totalFare;
      acc.completedFare += row.completedFare;
      return acc;
    },
    {
      totalDrivers: driverRows.length,
      totalRides: 0,
      completedRides: 0,
      inProgressRides: 0,
      scheduledRides: 0,
      cancelledRides: 0,
      totalPassengers: 0,
      totalFare: 0,
      completedFare: 0,
      unassignedRides,
      unassignedFare,
    }
  );

  return NextResponse.json({
    drivers: driverRows,
    totals,
  });
}
