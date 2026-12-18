import { prisma } from "@/lib/db/prisma";
import { generateRideNumber, generateKashafFileName, generateKashafId } from "@/lib/utils";
import {
  buildKashafContext,
  createDriverSnapshot,
  createVehicleSnapshot,
  createPassengerSnapshot,
  generateKashafPdf,
  TemplateFieldConfig,
  getNbisKashafFieldConfig,
  isNbisStyleTemplate,
} from "@/lib/pdf";
import { saveFile } from "@/lib/storage";
import type { RideInput } from "@/lib/validation/schemas";
import type { Prisma } from "@prisma/client";

export async function getDriverWithVehicle(driverId: string) {
  const driver = await prisma.driver.findUnique({
    where: { id: driverId },
    include: {
      assignments: {
        where: { isActive: true },
        include: { vehicle: true },
        take: 1,
      },
    },
  });
  return {
    driver,
    assignedVehicle: driver?.assignments[0]?.vehicle || null,
  };
}

export async function createRide(data: RideInput) {
  const maxSeq = await prisma.ride.aggregate({ _max: { rideSeqId: true } });
  const nextSeqId = (maxSeq._max.rideSeqId ?? 1699) + 1;
  const rideDate = new Date(data.date);
  const rideNumber = generateRideNumber(nextSeqId, rideDate);

  let driverSnapshot = null;
  let vehicleSnapshot = null;
  let vehicleId = data.vehicleId || null;

  if (data.driverId) {
    const { driver, assignedVehicle } = await getDriverWithVehicle(data.driverId);
    if (driver) driverSnapshot = createDriverSnapshot(driver);
    vehicleId = data.vehicleId || assignedVehicle?.id || null;
    if (vehicleId) {
      const vehicle = await prisma.vehicle.findUnique({ where: { id: vehicleId } });
      if (vehicle) vehicleSnapshot = createVehicleSnapshot(vehicle);
    }
  }

  // Build RidePassenger records: prefer inline passengers (no saved Passenger directory), fallback to passengerIds
  let ridePassengersCreate: Array<{
    passengerId?: string;
    sortOrder: number;
    passengerSnapshot?: Prisma.InputJsonValue;
  }> = [];

  if (data.passengers && data.passengers.length > 0) {
    ridePassengersCreate = data.passengers.map((p, index) => ({
      sortOrder: index,
      passengerSnapshot: createPassengerSnapshot({
        fullName: p.fullName.trim(),
        passportNumber: p.passportNumber?.trim() || null,
        nationality: p.nationality?.trim() || null,
        gender: p.gender?.trim() || null,
        visaType: p.visaType?.trim() || null,
      }) as unknown as Prisma.InputJsonValue,
    }));
  } else if (data.passengerIds.length > 0) {
    const passengers = await prisma.passenger.findMany({
      where: { id: { in: data.passengerIds } },
    });
    ridePassengersCreate = data.passengerIds.map((passengerId, index) => {
      const passenger = passengers.find((p) => p.id === passengerId);
      return {
        passengerId,
        sortOrder: index,
        passengerSnapshot: passenger
          ? (createPassengerSnapshot(passenger) as unknown as Prisma.InputJsonValue)
          : undefined,
      };
    });
  }

  const ride = await prisma.ride.create({
    data: {
      rideNumber,
      rideSeqId: nextSeqId,
      date: rideDate,
      time: data.time || "00:00",
      pickup: data.pickup,
      destination: data.destination,
      intermediateStops: data.intermediateStops,
      tripType: data.tripType,
      flightNumber: data.flightNumber,
      fare: data.fare != null ? data.fare : null,
      referral: data.referral || null,
      notes: data.notes,
      status: data.status,
      driverId: data.driverId || null,
      vehicleId,
      driverSnapshot: driverSnapshot as Prisma.InputJsonValue,
      vehicleSnapshot: vehicleSnapshot as Prisma.InputJsonValue,
      passengers: {
        create: ridePassengersCreate,
      },
    },
    include: {
      driver: true,
      vehicle: true,
      passengers: { include: { passenger: true }, orderBy: { sortOrder: "asc" } },
    },
  });

  return ride;
}

export async function updateRide(id: string, data: RideInput) {
  let driverSnapshot = null;
  let vehicleSnapshot = null;

  if (data.driverId) {
    const { driver, assignedVehicle } = await getDriverWithVehicle(data.driverId);
    if (driver) driverSnapshot = createDriverSnapshot(driver);
    const vehicleId = data.vehicleId || assignedVehicle?.id;
    if (vehicleId) {
      const vehicle = await prisma.vehicle.findUnique({ where: { id: vehicleId } });
      if (vehicle) vehicleSnapshot = createVehicleSnapshot(vehicle);
    }
  }

  await prisma.ridePassenger.deleteMany({ where: { rideId: id } });

  let ridePassengersCreate: Array<{
    passengerId?: string;
    sortOrder: number;
    passengerSnapshot?: Prisma.InputJsonValue;
  }> = [];

  if (data.passengers && data.passengers.length > 0) {
    ridePassengersCreate = data.passengers.map((p, index) => ({
      sortOrder: index,
      passengerSnapshot: createPassengerSnapshot({
        fullName: p.fullName.trim(),
        passportNumber: p.passportNumber?.trim() || null,
        nationality: p.nationality?.trim() || null,
        gender: p.gender?.trim() || null,
        visaType: p.visaType?.trim() || null,
      }) as unknown as Prisma.InputJsonValue,
    }));
  } else if (data.passengerIds.length > 0) {
    const passengers = await prisma.passenger.findMany({
      where: { id: { in: data.passengerIds } },
    });
    ridePassengersCreate = data.passengerIds.map((passengerId, index) => {
      const passenger = passengers.find((p) => p.id === passengerId);
      return {
        passengerId,
        sortOrder: index,
        passengerSnapshot: passenger
          ? (createPassengerSnapshot(passenger) as unknown as Prisma.InputJsonValue)
          : undefined,
      };
    });
  }

  const ride = await prisma.ride.update({
    where: { id },
    data: {
      date: new Date(data.date),
      time: data.time || "00:00",
      pickup: data.pickup,
      destination: data.destination,
      intermediateStops: data.intermediateStops,
      tripType: data.tripType,
      flightNumber: data.flightNumber,
      fare: data.fare != null ? data.fare : null,
      referral: data.referral || null,
      notes: data.notes,
      status: data.status,
      driverId: data.driverId || null,
      vehicleId: data.vehicleId || null,
      driverSnapshot: driverSnapshot as Prisma.InputJsonValue,
      vehicleSnapshot: vehicleSnapshot as Prisma.InputJsonValue,
      passengers: {
        create: ridePassengersCreate,
      },
    },
    include: {
      driver: true,
      vehicle: true,
      passengers: { include: { passenger: true }, orderBy: { sortOrder: "asc" } },
    },
  });

  return ride;
}

export async function generateKashafForRide(
  rideId: string,
  templateId?: string,
  preparedBy?: string,
  replaceDocumentId?: string
) {
  const [ride, explicitTemplate, defaultTemplate, activeTemplate, anyTemplate, defaultCompany, anyCompany] =
    await Promise.all([
      prisma.ride.findUnique({
        where: { id: rideId },
        include: {
          driver: true,
          vehicle: true,
          passengers: { include: { passenger: true }, orderBy: { sortOrder: "asc" } },
        },
      }),
      templateId ? prisma.kashafTemplate.findUnique({ where: { id: templateId } }) : Promise.resolve(null),
      !templateId ? prisma.kashafTemplate.findFirst({ where: { isDefault: true, isActive: true } }) : Promise.resolve(null),
      !templateId ? prisma.kashafTemplate.findFirst({ where: { isActive: true } }) : Promise.resolve(null),
      !templateId ? prisma.kashafTemplate.findFirst() : Promise.resolve(null),
      prisma.company.findFirst({ where: { isDefault: true } }),
      prisma.company.findFirst(),
    ]);

  if (!ride) throw new Error("Ride not found");

  let template = explicitTemplate ?? defaultTemplate ?? activeTemplate ?? anyTemplate;

  // Auto-heal: If template is missing from DB, auto-create the official default template
  if (!template) {
    const { getNbisKashafFieldConfig } = await import("@/lib/pdf");
    template = await prisma.kashafTemplate.create({
      data: {
        name: "NBIS Official Kashaf",
        description: "Official 2-page NBIS Kashaf form. Ride data is filled into this PDF automatically.",
        filePath: "public/templates/nbis-kashaf.pdf",
        version: 1,
        pageCount: 2,
        isActive: true,
        isDefault: true,
        fieldConfig: getNbisKashafFieldConfig() as unknown as Prisma.InputJsonValue,
      },
    });
  }

  let company = defaultCompany ?? anyCompany;
  if (!company) {
    company = await prisma.company.create({
      data: {
        name: "Nour Basirti Transport",
        nameAr: "نور بصيرتي للنقل",
        commercialRegistration: "7037856668",
        vatNumber: "300012345600003",
        phone: "+966 50 123 4567",
        email: "info@nourbasirti.com",
        country: "Saudi Arabia",
        isDefault: true,
      },
    });
  }

  const driverSnap = (ride.driverSnapshot as Record<string, unknown> | null) ||
    (ride.driver ? (createDriverSnapshot(ride.driver) as Record<string, unknown>) : null);
  const vehicleSnap = (ride.vehicleSnapshot as Record<string, unknown> | null) ||
    (ride.vehicle ? (createVehicleSnapshot(ride.vehicle) as Record<string, unknown>) : null);

  const passengers = ride.passengers.map((rp) => {
    const snap = (rp.passengerSnapshot as Record<string, unknown> | null) || {};
    const hasSnap = Boolean(snap.fullName);
    return {
      fullName: (hasSnap ? (snap.fullName as string) : rp.passenger?.fullName) || "",
      passportNumber: hasSnap ? (snap.passportNumber as string) : rp.passenger?.passportNumber,
      nationality: hasSnap ? (snap.nationality as string) : rp.passenger?.nationality,
      gender: hasSnap ? (snap.gender as string) : rp.passenger?.gender,
      visaType: hasSnap ? (snap.visaType as string) : rp.passenger?.visaType,
    };
  });

  const context = buildKashafContext(
    company,
    ride,
    driverSnap
      ? {
          name: (driverSnap.name as string) || "",
          nameAr: driverSnap.nameAr as string | undefined,
          iqamaNumber: driverSnap.iqamaNumber as string | undefined,
          phone: driverSnap.phone as string | undefined,
          nationality: driverSnap.nationality as string | undefined,
          licenseNumber: driverSnap.licenseNumber as string | undefined,
        }
      : null,
    vehicleSnap
      ? {
          vehicleType: (vehicleSnap.vehicleType as string) || "",
          make: (vehicleSnap.make as string) || "",
          model: (vehicleSnap.model as string) || "",
          plateNumber: (vehicleSnap.plateNumber as string) || "",
          vehicleId: vehicleSnap.vehicleId as string | undefined,
          color: vehicleSnap.color as string | undefined,
          capacity: vehicleSnap.capacity as number | undefined,
        }
      : null,
    passengers,
    preparedBy
  );

  // Generate Kashaf ID formatted as: SXA - 726420261113001685
  // Always use the ride's sequential ID (e.g. 1700, 1780) so the last digits in Kashaf match the ride ID
  let seq = ride.rideSeqId;
  if (!seq) {
    const parts = ride.rideNumber?.split("-");
    const last = parts?.[parts.length - 1];
    if (last && /^\d+$/.test(last)) {
      seq = parseInt(last, 10);
    }
  }
  if (!seq) {
    const maxSeq = await prisma.ride.aggregate({ _max: { rideSeqId: true } });
    seq = (maxSeq._max.rideSeqId ?? 1699) + 1;
  }
  const kashafId = generateKashafId({
    plateNumber: vehicleSnap?.plateNumber as string | undefined,
    date: ride.date,
    seq,
  });

  // Inject kashafId into context.ride.ride_number so the generator prints it at bottom right
  context.ride.ride_number = kashafId;

  const fieldConfig = isNbisStyleTemplate(template.pageCount)
    ? getNbisKashafFieldConfig()
    : (template.fieldConfig as unknown as TemplateFieldConfig);

  const pdfBytes = await generateKashafPdf(template.filePath, fieldConfig, context);

  const baseName = generateKashafFileName({
    companyNameAr: company.nameAr,
    companyName: company.name,
    date: ride.date,
    plateNumber: context.vehicle.plate_number,
    pickup: ride.pickup,
    destination: ride.destination,
  });
  let documentNumber = baseName;
  for (let n = 2; n < 50; n++) {
    const taken = await prisma.kashafDocument.findUnique({
      where: { documentNumber },
      select: { id: true },
    });
    if (!taken || (replaceDocumentId && taken.id === replaceDocumentId)) break;
    documentNumber = `${baseName} (${n})`;
  }
  const filePath = await saveFile("documents", Buffer.from(pdfBytes), `${documentNumber}.pdf`);

  const snapshot = {
    company: context.company,
    ride: context.ride,
    driver: context.driver,
    vehicle: context.vehicle,
    passengers: context.passengers,
    prepared_by: context.prepared_by,
    template: {
      fieldConfig: template.fieldConfig,
      filePath: template.filePath,
      pageCount: template.pageCount,
    },
    generatedAt: new Date().toISOString(),
  };

  const pdfBase64 = Buffer.from(pdfBytes).toString("base64");

  const docSelect = {
    id: true,
    documentNumber: true,
    rideId: true,
    templateId: true,
    filePath: true,
    status: true,
    passengerCount: true,
    snapshot: true,
    createdAt: true,
    updatedAt: true,
    ride: true,
    template: { select: { id: true, name: true, pageCount: true } },
  };

  if (replaceDocumentId) {
    const updated = await prisma.kashafDocument.update({
      where: { id: replaceDocumentId },
      data: {
        documentNumber,
        templateId: template.id,
        filePath,
        status: "GENERATED",
        snapshot: snapshot as Prisma.InputJsonValue,
        passengerCount: passengers.length,
        pdfData: pdfBase64,
      },
      select: docSelect,
    });

    await prisma.auditLog.create({
      data: {
        action: "REGENERATE_KASHAF_ON_EDIT",
        entityType: "KashafDocument",
        entityId: updated.id,
        details: {
          rideId: ride.id,
          documentNumber: updated.documentNumber,
          templateId: template.id,
        },
      },
    });

    return updated;
  }

  const document = await prisma.kashafDocument.create({
    data: {
      documentNumber,
      rideId: ride.id,
      templateId: template.id,
      filePath,
      status: "GENERATED",
      snapshot: snapshot as Prisma.InputJsonValue,
      passengerCount: passengers.length,
      pdfData: pdfBase64, // Store PDF bytes in database
    },
    select: docSelect,
  });

  await prisma.auditLog.create({
    data: {
      action: "GENERATE_KASHAF",
      entityType: "KashafDocument",
      entityId: document.id,
      details: {
        rideId: ride.id,
        documentNumber,
        templateId: template.id,
      },
    },
  });

  return document;
}

type DashboardStats = Awaited<ReturnType<typeof fetchDashboardStats>>;

async function fetchDashboardStats() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  const [
    totalRides,
    todayRides,
    upcomingRides,
    completedRides,
    totalDrivers,
    totalVehicles,
    totalPassengers,
    kashafDocuments,
    todayRidesList,
  ] = await Promise.all([
    prisma.ride.count(),
    prisma.ride.count({ where: { date: { gte: today, lt: tomorrow } } }),
    prisma.ride.count({ where: { status: "SCHEDULED", date: { gte: today } } }),
    prisma.ride.count({ where: { status: "COMPLETED" } }),
    prisma.driver.count({ where: { status: "ACTIVE" } }),
    prisma.vehicle.count(),
    prisma.passenger.count(),
    prisma.kashafDocument.count(),
    prisma.ride.findMany({
      where: { date: { gte: today, lt: tomorrow } },
      select: {
        id: true,
        rideNumber: true,
        time: true,
        pickup: true,
        destination: true,
        status: true,
        driver: { select: { name: true } },
        vehicle: { select: { make: true, model: true, plateNumber: true } },
        kashafDocuments: { take: 1, orderBy: { createdAt: "desc" }, select: { id: true } },
        _count: { select: { passengers: true } },
      },
      orderBy: { date: "asc" },
    }),
  ]);

  return {
    totalRides,
    todayRides,
    upcomingRides,
    completedRides,
    totalDrivers,
    totalVehicles,
    totalPassengers,
    kashafDocuments,
    todayRidesList,
  };
}

let cachedDashboardStats: { data: DashboardStats; expiresAt: number } | null = null;

export async function getDashboardStats(): Promise<DashboardStats> {
  const now = Date.now();
  if (cachedDashboardStats && cachedDashboardStats.expiresAt > now) {
    return cachedDashboardStats.data;
  }

  try {
    const result = await fetchDashboardStats();
    // Cache stats for 15 seconds to prevent hammering DB on frequent page navigations
    cachedDashboardStats = { data: result, expiresAt: now + 15000 };
    return result;
  } catch (error) {
    console.error("fetchDashboardStats error:", error);
    return {
      totalRides: 0,
      todayRides: 0,
      upcomingRides: 0,
      completedRides: 0,
      totalDrivers: 0,
      totalVehicles: 0,
      totalPassengers: 0,
      kashafDocuments: 0,
      todayRidesList: [],
    };
  }
}
