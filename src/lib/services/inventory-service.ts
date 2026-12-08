// Project and Plot setup — prd-corrections.md §15, §16; design.md §7.

import { randomUUID } from "node:crypto";
import { PlotType, type BoundaryKind, type BoundarySide } from "@prisma/client";
import { db } from "@/lib/db";
import {
  buildPlcSnapshot,
  calculateAreas,
  canEditPlotDetails,
  canSetRestriction,
  hasSides,
  plotReturnState,
  sidesSize,
  type AreaInput,
  type PlotSideLengths,
} from "@/lib/domain/inventory";
import { blocked, lockPlot, runCommand, type Tx } from "./command";
import { plcRules } from "./plc-service";
import { rebuildPlcSnapshot } from "./project-service";

export type BoundaryInput = {
  side: BoundarySide;
  kind: BoundaryKind;
  /** Compulsory when the side is a Road — it decides the PLC band (PRD §16.2). */
  roadWidthFt?: string;
  /** What is on that side, if it is worth naming. Optional for every kind. */
  reference?: string;
};

export type PlotRow = {
  plotNumber: string;
  plotType: PlotType;
  widthFt?: string;
  lengthFt?: string;
  exactAreaSqFt?: string;
  exactAreaReason?: string;
  /** Irregular Plot sides (owner, 2 Dec 2026); when given, Width and Length are their averages. */
  sides?: PlotSideLengths;
  /** No PLC field: applicability derives from these (PLC spec §4.1). */
  boundaries?: BoundaryInput[];
};

/**
 * PRD §16.2 — a Road side needs its width. That one is not decoration: without
 * it there is no PLC band to land in, so the row is refused rather than saving
 * inventory that cannot be priced.
 *
 * Every other side's reference is optional. Knowing a Plot sits on the east side
 * is useful even when nobody recorded which Plot it is.
 */
function validateBoundaries(plotNumber: string, boundaries: readonly BoundaryInput[] | undefined) {
  const seen = new Set<BoundarySide>();
  for (const boundary of boundaries ?? []) {
    if (seen.has(boundary.side)) {
      blocked(`Plot ${plotNumber}: the ${boundary.side.toLowerCase()} side is listed twice.`);
    }
    seen.add(boundary.side);

    if (boundary.kind === "ROAD" && !boundary.roadWidthFt?.trim()) {
      blocked(`Plot ${plotNumber}: a Road side needs its road width.`);
    }
    // A number, not just not-zero: "30 ft" or "1,200" is NaN, which passed
    // `<= 0` and then failed the Decimal column write with a raw error.
    const width = Number(boundary.roadWidthFt);
    if (boundary.kind === "ROAD" && !(Number.isFinite(width) && width > 0)) {
      blocked(`Plot ${plotNumber}: road width must be a number of feet greater than zero, such as 30.`);
    }
  }
}

function boundaryRows(boundaries: readonly BoundaryInput[] | undefined) {
  return (boundaries ?? []).map((b) => ({
    side: b.side,
    kind: b.kind,
    roadWidthFt: b.kind === "ROAD" ? b.roadWidthFt ?? null : null,
    reference: b.kind === "ROAD" ? null : b.reference?.trim().toUpperCase() || null,
  }));
}

function areaInput(row: PlotRow): AreaInput {
  // An irregular Plot keeps its sides beside the typed area (owner, 18 Nov
  // 2026), so they are checked here rather than only by the area sum.
  for (const [name, side] of [["Width", row.widthFt], ["Length", row.lengthFt]] as const) {
    if (side && !(Number(side) > 0)) blocked(`Plot ${row.plotNumber}: ${name} must be a number of feet, such as 40'6".`);
  }
  // Sides (owner, 2 Dec 2026) are checked here so the refusal names the Plot; a typed
  // exact area still wins, and the sides are kept for the drawing.
  if (hasSides(row.sides)) {
    try {
      sidesSize(row.sides!);
    } catch (error) {
      blocked(`Plot ${row.plotNumber}: ${error instanceof Error ? error.message : "check the sides."}`);
    }
    if (!row.exactAreaSqFt) return { kind: "SIDES", sides: row.sides! };
  }
  if (row.exactAreaSqFt) {
    return {
      kind: "EXACT",
      exactAreaSqFt: row.exactAreaSqFt,
      reason: row.exactAreaReason ?? "",
    };
  }
  if (!row.widthFt || !row.lengthFt) {
    throw new Error(`Plot ${row.plotNumber}: enter Width and Length, the sides, or an exact area with a reason.`);
  }
  return { kind: "REGULAR", widthFt: row.widthFt, lengthFt: row.lengthFt };
}

/** Width, Length and the five sides as saved: with sides, Width and Length are their averages (null for three). */
function sizeColumns(row: { widthFt?: string; lengthFt?: string; sides?: PlotSideLengths }) {
  const sides = hasSides(row.sides) ? row.sides! : null;
  const size = sides ? sidesSize(sides) : null;
  const value = (v: string | undefined) => (v?.trim() ? v.trim() : null);
  return {
    widthFt: size ? (size.widthFt?.toFixed(3) ?? null) : (row.widthFt ?? null),
    lengthFt: size ? (size.lengthFt?.toFixed(3) ?? null) : (row.lengthFt ?? null),
    sideNorthFt: value(sides?.northFt),
    sideEastFt: value(sides?.eastFt),
    sideSouthFt: value(sides?.southFt),
    sideWestFt: value(sides?.westFt),
    sideOtherFt: value(sides?.otherFt),
    // The sixth side (owner, 8 Dec 2026) only goes with Other; sidesSize has refused it alone.
    sideOther2Ft: value(sides?.otherFt) ? value(sides?.other2Ft) : null,
    // The corner Other cuts (owner, 2 Dec 2026); sidesSize has already refused Other without one.
    sideOtherCorner: value(sides?.otherFt) ? (sides?.otherCorner ?? null) : null,
  };
}

/**
 * PRD §16.4 — controlled Excel-style grid preparation inside the CRM. This is
 * the only bulk path; there is no routine user CSV upload.
 */
export async function prepareInventory(args: {
  idempotencyKey: string;
  actorRef: string;
  actorRole: string;
  projectId: string;
  rows: PlotRow[];
}) {
  if (args.rows.length === 0) blocked("Add at least one Plot row before saving.");
  // Plot numbers and reasons are kept in capitals, like a Member's details (owner, 18 Nov 2026).
  const rows = args.rows.map((row) => ({
    ...row,
    plotNumber: row.plotNumber.trim().toUpperCase(),
    exactAreaReason: row.exactAreaReason?.trim().toUpperCase(),
  }));

  return runCommand(
    {
      idempotencyKey: args.idempotencyKey,
      operation: "INVENTORY_PREPARE",
      actorRef: args.actorRef,
      actorRole: args.actorRole,
      payload: { projectId: args.projectId, rows: args.rows },
    },
    async (tx) => {
      const project = await tx.project.findUniqueOrThrow({ where: { id: args.projectId } });

      // Fail the whole grid rather than saving half of it.
      const seen = new Set<string>();
      for (const row of rows) {
        const key = `${row.plotType}|${row.plotNumber}`;
        if (seen.has(key)) {
          blocked(`Plot ${row.plotNumber} (${row.plotType}) appears twice in this grid.`);
        }
        seen.add(key);

        // PRD §8.1 — a Commercial Project cannot contain a Residential Plot.
        if (project.type === "COMMERCIAL" && row.plotType === "RESIDENTIAL") {
          blocked(`Plot ${row.plotNumber}: a Commercial Project cannot contain a Residential Plot.`);
        }
        validateBoundaries(row.plotNumber, row.boundaries);
      }

      // A number already used in this Project would hit the Plot unique key and
      // roll the whole grid back with a raw error. Name every clash instead.
      const taken = await tx.plot.findMany({
        where: {
          projectId: args.projectId,
          OR: rows.map((row) => ({ plotType: row.plotType, plotNumber: row.plotNumber })),
        },
        select: { plotType: true, plotNumber: true },
      });
      if (taken.length > 0) {
        const list = taken.map((p) => `${p.plotNumber} (${p.plotType})`).join(", ");
        blocked(`These Plot numbers already exist in this Project: ${list}. Use new numbers.`);
      }

      // Activating a Project is what releases its inventory, and a Project that
      // is already Active has said that once. A Plot prepared into it afterwards
      // was arriving Not Yet Released with no way back out in bulk — Active to
      // Active is refused, so every Plot needed its own Make Available click.
      // Not Yet Released is not a restriction anybody chose; it is the absence
      // of a release this Project already granted.
      //
      // MD's Plots only: anyone else's wait Not Yet Released for MD, even in an
      // Active Project — a tick to add Plots is not a tick to put them on sale
      // (owner, 24 Nov 2026). They are released with Make Available.
      const releasedOnArrival = project.status === "ACTIVE" && args.actorRole === "MD";
      const startStatus = releasedOnArrival ? ("AVAILABLE" as const) : ("NOT_AVAILABLE" as const);
      const startRestriction = releasedOnArrival ? ("NONE" as const) : ("NOT_YET_RELEASED" as const);

      // Three inserts for the whole grid, not three per Plot: the database is a
      // continent away from the app (Render Singapore, Supabase Mumbai), and a
      // fifty-Plot grid spent ten seconds on round trips (owner, 18 Nov 2026).
      // The ids are made here so the sides and events can point at their Plot.
      const plots = rows.map((row) => {
        const areas = calculateAreas(areaInput(row));
        return {
          id: randomUUID(),
          projectId: args.projectId,
          plotNumber: row.plotNumber,
          plotType: row.plotType,
          ...sizeColumns(row),
          exactAreaSqFt: row.exactAreaSqFt ?? null,
          exactAreaReason: row.exactAreaReason ?? null,
          areaSqFt: areas.areaSqFt.toFixed(4),
          areaSqYd: areas.areaSqYd.toFixed(4),
          areaSqM: areas.areaSqM.toFixed(4),
          // Unreleased until the Project is activated (PRD §16.1) — and
          // already released when it activated before this Plot existed.
          status: startStatus,
          restriction: startRestriction,
        };
      });
      await tx.plot.createMany({ data: plots });
      await tx.plotBoundary.createMany({
        data: rows.flatMap((row, i) => boundaryRows(row.boundaries).map((b) => ({ ...b, plotId: plots[i].id }))),
      });
      await tx.plotEvent.createMany({
        data: plots.map((plot) => ({
          plotId: plot.id,
          actorRef: args.actorRef,
          action: "PLOT_PREPARED",
          toStatus: startStatus,
          toRestriction: startRestriction,
        })),
      });
      const created = plots.map((plot) => plot.id);

      return {
        result: { createdPlotIds: created, count: created.length, released: releasedOnArrival },
        audit: {
          entity: "Project",
          entityId: args.projectId,
          action: "INVENTORY_PREPARED",
          after: { count: created.length },
        },
      };
    }
  );
}

/**
 * PRD §8.4 "Edit Plot Details" — the authorised correction that had no home.
 * Until now a Plot's dimensions and boundaries could only be set once, at
 * Prepare Inventory, and never fixed; a wrong road width was wrong for the life
 * of the Plot, and with it the PLC.
 *
 * PRD §8.7 governs it: a compulsory reason, old and new kept in History, and
 * revalidation of PLC. The first two are written below. The third needs no code
 * of its own — effective PLC derives from these boundaries on every read, so an
 * Available Plot is already correct the moment this returns. What a frozen Hold
 * or Booking snapshot froze is deliberately untouched (PLC spec §7.2): this
 * reports that the snapshot no longer matches, and correctPlcSnapshot is the
 * separate, audited decision to carry the fix into it.
 */
export async function updatePlotDetails(args: {
  idempotencyKey: string;
  actorRef: string;
  actorRole: string;
  plotId: string;
  /** Owner, 23 Nov 2026 — the number is correctable too. Kept in capitals. */
  plotNumber?: string;
  widthFt?: string;
  lengthFt?: string;
  exactAreaSqFt?: string;
  exactAreaReason?: string;
  /** Irregular Plot sides (owner, 2 Dec 2026). */
  sides?: PlotSideLengths;
  /** Owner, 2 Dec 2026 — the Type is correctable too. */
  plotType?: PlotType;
  boundaries: BoundaryInput[];
  reason: string;
}) {
  if (!args.reason.trim()) blocked("A compulsory reason is required to edit Plot details.");
  if (args.plotNumber !== undefined && !args.plotNumber.trim()) blocked("Plot No. cannot be blank.");

  return runCommand(
    {
      idempotencyKey: args.idempotencyKey,
      operation: "PLOT_UPDATE_DETAILS",
      actorRef: args.actorRef,
      actorRole: args.actorRole,
      payload: { plotId: args.plotId },
    },
    async (tx) => {
      await lockPlot(tx, args.plotId);
      const plot = await tx.plot.findUniqueOrThrow({
        where: { id: args.plotId },
        include: {
          boundaries: true,
          plcSnapshots: { where: { isCurrent: true }, take: 1 },
          project: {
            include: {
              plcRuleVersions: { where: { status: "PUBLISHED" }, include: { components: true }, take: 1 },
            },
          },
        },
      });

      // The Plot's width, length and sides are frozen into a submitted Booking
      // Request and into the PLC beside it. Editing them here would not correct
      // that Booking, only disagree with it.
      // Owner, 2 Dec 2026: the MD corrects a booked Plot too; anyone else still corrects it through the Booking.
      if (!canEditPlotDetails(plot.status, args.actorRole)) {
        blocked(
          `Plot ${plot.plotNumber} is ${plot.status.replaceAll("_", " ").toLowerCase()}. Its ` +
            `dimensions and sides are frozen into the Booking; correct them through the Booking.`
        );
      }

      const plotNumber = args.plotNumber?.trim().toUpperCase() || plot.plotNumber;
      if (args.plotType !== undefined && !Object.values(PlotType).includes(args.plotType)) blocked("Choose a Plot Type from the list.");
      const plotType = args.plotType ?? plot.plotType;
      // The unique key would refuse a clash with a raw error; name it instead.
      if (plotNumber !== plot.plotNumber || plotType !== plot.plotType) {
        const taken = await tx.plot.findFirst({
          where: { projectId: plot.projectId, plotType, plotNumber, id: { not: plot.id } },
          select: { id: true },
        });
        if (taken) blocked(`Plot ${plotNumber} (${plotType}) already exists in this Project. Use a new number.`);
      }

      validateBoundaries(plotNumber, args.boundaries);
      const areas = calculateAreas(
        areaInput({
          plotNumber,
          plotType,
          widthFt: args.widthFt,
          lengthFt: args.lengthFt,
          exactAreaSqFt: args.exactAreaSqFt,
          exactAreaReason: args.exactAreaReason,
          sides: args.sides,
        })
      );
      const size = sizeColumns(args);
      const sidesOf = (p: { sideNorthFt: unknown; sideEastFt: unknown; sideSouthFt: unknown; sideWestFt: unknown; sideOtherFt: unknown; sideOther2Ft: unknown; sideOtherCorner: unknown }) =>
        [p.sideNorthFt, p.sideEastFt, p.sideSouthFt, p.sideWestFt, p.sideOtherFt, p.sideOther2Ft, p.sideOtherCorner].map((v) => (v == null ? null : String(v)));

      const before = {
        plotNumber: plot.plotNumber,
        plotType: plot.plotType,
        widthFt: plot.widthFt?.toString() ?? null,
        lengthFt: plot.lengthFt?.toString() ?? null,
        areaSqFt: plot.areaSqFt.toFixed(4),
        // The override and its reason are corrected here too, so History can
        // say what they were before.
        exactAreaSqFt: plot.exactAreaSqFt?.toString() ?? null,
        exactAreaReason: plot.exactAreaReason ?? null,
        // North, East, South, West, Other (owner, 2 Dec 2026).
        sides: sidesOf(plot),
        boundaries: plot.boundaries.map((b) => ({
          side: b.side,
          kind: b.kind,
          roadWidthFt: b.roadWidthFt?.toString() ?? null,
          reference: b.reference,
        })),
      };

      // Replaced wholesale: the four sides are one fact about the Plot, and
      // patching them side by side would let a half-applied edit survive.
      await tx.plotBoundary.deleteMany({ where: { plotId: args.plotId } });
      await tx.plot.update({
        where: { id: args.plotId },
        data: {
          plotNumber,
          plotType,
          ...size,
          exactAreaSqFt: args.exactAreaSqFt ?? null,
          // A reason belongs to an exact area: cleared back to a regular Plot,
          // the old reason stayed and the page kept an "Override reason" row.
          exactAreaReason: args.exactAreaSqFt ? (args.exactAreaReason ?? null) : null,
          areaSqFt: areas.areaSqFt.toFixed(4),
          areaSqYd: areas.areaSqYd.toFixed(4),
          areaSqM: areas.areaSqM.toFixed(4),
          boundaries: { create: boundaryRows(args.boundaries) },
        },
      });

      // PRD §8.7 revalidation. The Plot's own PLC is already right; the question
      // this answers is whether a frozen snapshot has drifted away from it.
      const version = plot.project.plcRuleVersions[0];
      const frozen = plot.plcSnapshots[0] ?? null;
      let plcSnapshotNeedsCorrection = false;
      if (version && frozen) {
        try {
          const effective = buildPlcSnapshot(args.boundaries, plcRules(version.components));
          plcSnapshotNeedsCorrection = !effective.totalPercent.equals(frozen.totalPercent);
        } catch {
          // An unevaluable configuration is a PLC problem, not a reason to
          // refuse a boundary correction that may be what fixes it.
          plcSnapshotNeedsCorrection = true;
        }
      }

      // Owner, 2 Dec 2026 (B): the MD's correction carries into the Location Charge frozen on the
      // Hold or Booking at once — re-derived from the new sides against the rule version it froze.
      // A configuration that cannot be evaluated leaves it for the separate correction, as before.
      if (plcSnapshotNeedsCorrection && args.actorRole === "MD" && frozen) {
        try {
          await rebuildPlcSnapshot(tx, frozen.id, args.actorRef, `Corrected with the Plot by MD: ${args.reason}`);
          plcSnapshotNeedsCorrection = false;
        } catch {
          plcSnapshotNeedsCorrection = true;
        }
      }

      const after = {
        plotNumber,
        plotType,
        widthFt: size.widthFt,
        lengthFt: size.lengthFt,
        areaSqFt: areas.areaSqFt.toFixed(4),
        exactAreaSqFt: args.exactAreaSqFt ?? null,
        exactAreaReason: args.exactAreaReason ?? null,
        sides: sidesOf(size),
        boundaries: boundaryRows(args.boundaries),
      };

      await tx.plotEvent.create({
        data: {
          plotId: args.plotId,
          actorRef: args.actorRef,
          action: "PLOT_DETAILS_CORRECTED",
          reason: args.reason,
        },
      });

      return {
        result: { plotId: args.plotId, plcSnapshotNeedsCorrection },
        audit: {
          entity: "Plot",
          entityId: args.plotId,
          action: "PLOT_DETAILS_CORRECTED",
          before,
          after,
          reason: args.reason,
        },
      };
    }
  );
}

/** Everything that points at a Plot and outlives it, named for the refusal. */
const PLOT_LINKS = {
  holds: "Hold",
  holdRequests: "Hold Request",
  bookings: "Booking",
  acquisitions: "Acquisition",
  changePlotFrom: "Change Plot request",
  changePlotTo: "Change Plot request",
  plcSnapshots: "Location Charge snapshot",
  enquiries: "Enquiry",
  tasks: "Task",
} as const;

/**
 * Why this Plot cannot be deleted, or null when it can. Only a Plot nothing
 * else uses may go — one prepared by mistake. A Plot that was ever held,
 * booked, bought back or named on an Enquiry or Task is part of that record.
 */
export async function plotDeleteBlocker(client: Tx, plotId: string): Promise<string | null> {
  const plot = await client.plot.findUnique({
    where: { id: plotId },
    select: { _count: { select: Object.fromEntries(Object.keys(PLOT_LINKS).map((k) => [k, true])) } },
  });
  if (!plot) return null;
  const used = Object.entries(plot._count as Record<keyof typeof PLOT_LINKS, number>)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${n} ${PLOT_LINKS[k as keyof typeof PLOT_LINKS]}${n > 1 ? "s" : ""}`);
  return used.length ? `Cannot delete: this Plot has ${used.join(", ")} linked to it.` : null;
}

/**
 * Owner, 23 Nov 2026 — delete a Plot for good. Its sides and its own History
 * go with it; the audit row keeps what it was and why it was deleted.
 */
export async function deletePlot(args: {
  idempotencyKey: string;
  actorRef: string;
  actorRole: string;
  plotId: string;
  reason: string;
}) {
  if (!args.reason.trim()) blocked("A compulsory reason is required to delete a Plot.");

  return runCommand(
    {
      idempotencyKey: args.idempotencyKey,
      operation: "PLOT_DELETE",
      actorRef: args.actorRef,
      actorRole: args.actorRole,
      payload: { plotId: args.plotId, reason: args.reason },
    },
    async (tx) => {
      await lockPlot(tx, args.plotId);
      const plot = await tx.plot.findUniqueOrThrow({
        where: { id: args.plotId },
        include: { project: { select: { projectCode: true } } },
      });
      const blocker = await plotDeleteBlocker(tx, plot.id);
      if (blocker) blocked(blocker);

      await tx.plotEvent.deleteMany({ where: { plotId: plot.id } });
      await tx.plot.delete({ where: { id: plot.id } }); // sides cascade

      return {
        result: { plotNumber: plot.plotNumber },
        audit: {
          entity: "Plot",
          entityId: plot.id,
          action: "PLOT_DELETED",
          reason: args.reason,
          before: {
            projectCode: plot.project.projectCode,
            plotNumber: plot.plotNumber,
            plotType: plot.plotType,
            status: plot.status,
            areaSqFt: plot.areaSqFt.toFixed(4),
          },
        },
      };
    }
  );
}

/**
 * DESIGN §7.4 — Make Available carries a compulsory reason. It never also
 * places a Hold; the combined action was removed (PRD §15.1).
 */
export async function makeAvailable(args: {
  idempotencyKey: string;
  actorRef: string;
  actorRole: string;
  plotId: string;
  reason: string;
}) {
  if (!args.reason.trim()) blocked("A compulsory reason is required to make a Plot Available.");

  return runCommand(
    {
      idempotencyKey: args.idempotencyKey,
      operation: "PLOT_MAKE_AVAILABLE",
      actorRef: args.actorRef,
      actorRole: args.actorRole,
      payload: { plotId: args.plotId },
    },
    async (tx) => {
      await lockPlot(tx, args.plotId);
      const plot = await tx.plot.findUniqueOrThrow({ where: { id: args.plotId } });

      if (plot.status !== "NOT_AVAILABLE") {
        blocked(`Plot is ${plot.status.replaceAll("_", " ").toLowerCase()}; only a Not Available Plot can be released.`);
      }

      await tx.plot.update({
        where: { id: args.plotId },
        data: { restriction: "NONE", restrictionReason: null, status: "AVAILABLE" },
      });
      await tx.plotEvent.create({
        data: {
          plotId: args.plotId,
          actorRef: args.actorRef,
          action: "PLOT_MADE_AVAILABLE",
          fromStatus: plot.status,
          toStatus: "AVAILABLE",
          fromRestriction: plot.restriction,
          toRestriction: "NONE",
          reason: args.reason,
        },
      });

      return {
        result: { plotId: args.plotId, status: "AVAILABLE" },
        audit: {
          entity: "Plot",
          entityId: args.plotId,
          action: "PLOT_MADE_AVAILABLE",
          before: { status: plot.status, restriction: plot.restriction },
          after: { status: "AVAILABLE", restriction: "NONE" },
          reason: args.reason,
        },
      };
    }
  );
}

/** Applying Not for Sale or Pledge routes through the same return rule. */
export async function setRestriction(args: {
  idempotencyKey: string;
  actorRef: string;
  actorRole: string;
  plotId: string;
  restriction: "NONE" | "NOT_YET_RELEASED" | "NOT_FOR_SALE" | "PLEDGE";
  reason: string;
}) {
  if (!args.reason.trim()) blocked("A compulsory reason is required to change a Plot restriction.");

  return runCommand(
    {
      idempotencyKey: args.idempotencyKey,
      operation: "PLOT_SET_RESTRICTION",
      actorRef: args.actorRef,
      actorRole: args.actorRole,
      payload: { plotId: args.plotId, restriction: args.restriction },
    },
    async (tx) => {
      await lockPlot(tx, args.plotId);
      const plot = await tx.plot.findUniqueOrThrow({ where: { id: args.plotId } });

      if (!canSetRestriction(plot.status)) {
        blocked(
          `Plot is ${plot.status.replaceAll("_", " ").toLowerCase()}. Restrictions apply only to ` +
            `unallocated inventory — release the current allocation first.`
        );
      }

      const next = plotReturnState(args.restriction, args.reason);
      await tx.plot.update({
        where: { id: args.plotId },
        data: {
          restriction: args.restriction,
          restrictionReason: args.restriction === "NONE" ? null : args.reason,
          status: next.status,
        },
      });
      await tx.plotEvent.create({
        data: {
          plotId: args.plotId,
          actorRef: args.actorRef,
          action: "PLOT_RESTRICTION_CHANGED",
          fromStatus: plot.status,
          toStatus: next.status,
          fromRestriction: plot.restriction,
          toRestriction: args.restriction,
          reason: args.reason,
        },
      });

      return {
        result: { plotId: args.plotId, status: next.status, message: next.message },
        audit: {
          entity: "Plot",
          entityId: args.plotId,
          action: "PLOT_RESTRICTION_CHANGED",
          before: { restriction: plot.restriction, status: plot.status },
          after: { restriction: args.restriction, status: next.status },
          reason: args.reason,
        },
      };
    }
  );
}

/**
 * One Plot, with everything DESIGN §7.2 puts on its page. Payment and
 * commission are deliberately not read here: the Booking owns both and its own
 * screen shows them, so the page links there rather than growing a second copy
 * that has to be kept in step.
 */
export function getPlot(plotId: string) {
  return db.plot.findUnique({
    where: { id: plotId },
    include: {
      project: {
        include: {
          plcRuleVersions: { where: { status: "PUBLISHED" }, include: { components: true }, take: 1 },
        },
      },
      boundaries: true,
      holds: {
        where: { status: { in: ["ACTIVE", "FROZEN"] } },
        include: {
          person: { include: { customerProfile: { select: { customerId: true } } } },
          // PRD §10.2 — a Hold is read with who got it done, who is answerable
          // for it, and the charge it froze.
          sourcedByPerson: {
            include: { memberProfile: { select: { memberId: true } } },
          },
          plcSnapshot: { include: { ruleVersion: { select: { version: true } } } },
        },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
      bookings: {
        orderBy: { createdAt: "desc" },
        include: {
          // Who bought it, as they are filed — the Plot page names the Customer
          // by their id the way every other screen does.
          primaryPerson: { include: { customerProfile: { select: { customerId: true } } } },
          // The charge as it stood when the Booking froze it, so the Plot can
          // say when the current rules would work out differently.
          plcSnapshot: { include: { ruleVersion: { select: { version: true } } } },
        },
        take: 1,
      },
      // Append-only, newest first (PRD §23.5).
      events: { orderBy: { at: "desc" }, take: 50 },
    },
  });
}

/**
 * The one inventory query. The Plot Inventory page reads through this rather
 * than repeating the shape, so a change to what a row needs happens once.
 */
export function listPlots(projectId?: string) {
  return db.plot.findMany({
    where: projectId ? { projectId } : undefined,
    include: {
      project: true,
      boundaries: true,
      // FROZEN is included so a Plot Waiting for Booking Approval still shows
      // who it is held for, instead of an empty panel.
      holds: {
        where: { status: { in: ["ACTIVE", "FROZEN"] } },
        include: {
          person: true,
          // Who asked for the Hold, beside who it is for. The two are often
          // different people — a Member gets one done for a Customer — and the
          // row printed only the second of them.
          sourcedByPerson: {
            include: {
              memberProfile: { select: { memberId: true } },
              customerProfile: { select: { customerId: true } },
            },
          },
          // Decided requests as well as the pending one: an Admin deciding a
          // further extension is deciding it against the ones before it.
          extensionRequests: { orderBy: { createdAt: "desc" }, take: 5 },
        },
        take: 1,
      },
      // Why this Plot was held before, for the Hold dialog to show. A Plot that
      // has been held and let go three times is worth knowing about before
      // holding it a fourth, and the reason was already being written here.
      // Three, not all of them: this is context beside a form, not a history.
      events: {
        where: { action: "HOLD_CREATED" },
        orderBy: { at: "desc" },
        take: 3,
      },
    },
    orderBy: [{ project: { name: "asc" } }, { plotType: "asc" }, { plotNumber: "asc" }],
    take: 500,
  });
}
