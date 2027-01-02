"use client";

// Plot Inventory table and state actions — design.md §7.
// Actions are hidden by permission for clarity; the server re-checks every one.

import React from "react";
import { safely } from "@/lib/safely";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, ChevronsUpDown, Plus, Search, X, Trash2, Pencil, Lock, Pause, Calendar, XCircle } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { PersonLink } from "@/components/person-link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, NO_STEPPER } from "@/components/ui/input";
import { Field, Modal, ModalError, inputClass } from "@/components/ui/modal";
import { RemarkSelect } from "@/components/ui/remark-select";
import type { SoldByType } from "@prisma/client";
import { PersonPicker, personLabel } from "@/components/person-picker";
// ponytail: the two dialogs are imported from the Bookings screen's own module,
// so /plots ships that module too. Pull them into their own file if the
// inventory bundle starts to matter.
import {
  BookingFormDialog,
  Choice,
  CustomerParties,
  DeliverDialog,
  FormSection,
  ReviewDialog,
  type BookableView,
  type BookingRowView,
  type MemberView,
  type PersonView,
} from "@/app/bookings/bookings-client";
import {
  decideBookingRequestAction,
  loadBookingDetail,
  recordCompletionAction,
  recordFinalBuyersAction,
  submitBookingRequestAction,
  type BookingDetail,
  type PartyInput,
} from "@/app/bookings/actions";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  formatIst,
  formatIstDateTime,
  formatPercent,
  dimensionText,
  formatDimension,
  formatPlotSize,
  formatQuantity,
  parseDimension,
  typeDimension,
  type StaffRole,
} from "@/lib/tasks";
// The grid computes Area and Location Charge live from the same domain rules
// the server runs on save, which is the only way the two cannot disagree. It
// costs decimal.js in the client bundle (~30 kB). Recomputing in float here
// would be smaller and wrong, so the size is the right trade.
import {
  buildPlcSnapshot,
  calculateAreas,
  displayStatus,
  locationChargeLabel,
  plcDisplayComponents,
  type PlotStatus,
  type ProjectStatus,
  type Boundary,
  type PlcComponentRule,
  type PlotSideLengths,
  CORNER_LABEL,
} from "@/lib/domain/inventory";
import { MAX_EXTENSION_DAYS } from "@/lib/domain/holds";
import {
  cancelHoldAction,
  createHoldAction,
  decideHoldExtensionAction,
  decideHoldRequestAction,
  makeAvailableAction,
  prepareInventoryAction,
  requestExtensionAction,
  type ActionResult,
} from "./actions";

export type PlotRowView = {
  id: string;
  project: string;
  projectCode: string;
  projectId: string;
  plotType: string;
  plotNumber: string;
  areaSqYd: string;
  areaSqFt: string;
  areaSqM: string;
  status: string;
  /** Most recent HOLD_CREATED reasons on this Plot, newest first. */
  pastHolds: Array<{ at: string; actorRef: string; reason: string | null }>;
  restriction: string;
  restrictionReason: string | null;
  widthFt: string;
  lengthFt: string;
  exactAreaSqFt: string;
  exactAreaReason: string;
  /** Irregular sides as saved (owner, 2 Dec 2026). */
  sides: SideTexts;
  boundaries: BoundaryRow[];
  /** PLC spec §15.2 — effective total and the deduplicated breakdown behind it. */
  plc: {
    version: number;
    totalPercent: string;
    /** What the charge is for, already shortened for display. */
    components: Array<{ label: string; evidence: string }>;
  } | null;
  plcIssue: string | null;
  hold: {
    id: string;
    heldForName: string;
    heldForPersonId: string;
    /** Who asked for it: the 3% Club, a Member, or a Customer (PRD §11.4). */
    sourcedByType: SoldByType;
    sourcedByName: string | null;
    sourcedByRef: string | null;
    expiresAt: string;
    extensionCount: number;
    pendingExtension: boolean;
    pendingExtensionId: string | null;
    pendingExtensionReason: string | null;
    extensions: Array<{
      at: string;
      byRef: string;
      reason: string;
      hours: number;
      status: string;
      decidedByRef: string | null;
      decisionNote: string | null;
    }>;
    /** Frozen behind a Booking Request — the timer is not running (PRD §10.5). */
    frozen: boolean;
  } | null;
};

export type HoldRequestView = {
  id: string;
  /** The row the request is shown on. */
  plotId: string;
  project: string;
  plot: string;
  plotStatus: string;
  buyer: string;
  buyerPersonId: string;
  member: string;
  memberPersonId: string;
  createdAt: string;
  expiresAt: string;
  queuePosition: number;
};

export type BoundaryRow = {
  side: string;
  kind: string;
  roadWidthFt: string;
  reference: string;
};

export type ProjectView = {
  id: string;
  name: string;
  city?: string | null;
  location?: string | null;
  status: string;
  /** The configured bands, so the grid derives the same PLC the server will. */
  plcComponents: Array<{ category: string; threshold: string | null; percent: string; remark?: string | null }>;
};

function projectFullLabel(p: { name: string; city?: string | null; location?: string | null }): string {
  const loc = [p.location, p.city].filter(Boolean).join(", ");
  return loc ? `${p.name} — ${loc}` : p.name;
}

const STATUS_LABEL: Record<string, string> = {
  NOT_AVAILABLE: "Not Available",
  AVAILABLE: "Available",
  HOLD: "Hold",
  WAITING_FOR_BOOKING_APPROVAL: "Waiting Approval",
  BOOKED: "Booked",
  PAYMENT_COMPLETED: "Payment Completed",
  REFUND_PENDING: "Refund Pending",
  DELIVERED: "Delivered",
};

/**
 * The order the status groups read in when the Action column is grouped.
 *
 * Lifecycle order, with what can still be sold first: a list grouped by what
 * can be done to a row should open on the rows something can be done to, not
 * on the ones that are finished or were never for sale. A status missing from
 * this list sorts to the end rather than disappearing.
 */
const STATUS_GROUP_ORDER = [
  "AVAILABLE",
  "HOLD",
  "WAITING_FOR_BOOKING_APPROVAL",
  "BOOKED",
  "PAYMENT_COMPLETED",
  "DELIVERED",
  "REFUND_PENDING",
  "NOT_AVAILABLE",
];

const statusRank = (status: string) => {
  const at = STATUS_GROUP_ORDER.indexOf(status);
  return at === -1 ? STATUS_GROUP_ORDER.length : at;
};

/**
 * The row's own buttons. `sm` (h-8, text-xs) reads as a footnote next to the
 * data; the default (h-10) is a page-level button and makes every row as tall
 * as itself. This sits between the two — one class, so the four of them cannot
 * drift apart.
 */
/**
 * Why this Plot is in this state, for the status badge to carry on hover.
 *
 * The row shows what the state is; the reason lives on the Plot's page. This is
 * the middle ground — the answer without the trip, on the word that raised the
 * question. A native title rather than a tooltip component: it needs no script,
 * and a screen reader reads it out where a styled div would not.
 */
/**
 * Who asked for the Hold, in the words the row has space for.
 *
 * A Hold has two people in it and the row was printing one. A Member gets one
 * done for a Customer, a Customer for a Member, and the 3% Club does its own —
 * "Held for Sneha Ojha" alone does not say which of those happened.
 */
function holdRequestedBy(hold: NonNullable<PlotRowView["hold"]>): string {
  if (hold.sourcedByType === "THREE_PERCENT_CLUB") return "3% Club direct";
  const kind = hold.sourcedByType === "MEMBER" ? "Member" : "Customer";
  const who = [hold.sourcedByRef, hold.sourcedByName].filter(Boolean).join(" · ");
  return who ? `Requested by ${kind} ${who}` : `Requested by a ${kind}`;
}

function statusReason(plot: PlotRowView, because: string | null): string | null {
  const parts: string[] = [];

  if (because) parts.push(because);

  if (plot.hold) {
    parts.push(`Held for ${plot.hold.heldForName}`);
    parts.push(holdRequestedBy(plot.hold));
    parts.push(
      plot.hold.frozen
        ? "Timer frozen — a Booking Request is under review"
        : `Expires ${formatIstDateTime(plot.hold.expiresAt)}`
    );
    if (plot.hold.extensionCount > 0) {
      parts.push(`${plot.hold.extensionCount} extension(s) so far`);
    }
    // The newest HOLD_CREATED reason on this Plot is this Hold's own.
    const held = plot.pastHolds.find((h) => h.reason?.trim());
    if (held?.reason) parts.push(`Reason: ${held.reason}`);
  }

  if (plot.restriction === "NOT_YET_RELEASED") {
    parts.push("Not yet released — prepared but never made Available");
  } else if (plot.restriction !== "NONE") {
    const label = RESTRICTION_REASON_LABEL[plot.restriction] ?? plot.restriction;
    parts.push(plot.restrictionReason ? `${label}: ${plot.restrictionReason}` : label);
  }

  return parts.length > 0 ? parts.join("\n") : null;
}

const RESTRICTION_REASON_LABEL: Record<string, string> = {
  // The same word the Projects screen and the Change restriction dialog use.
  NOT_YET_RELEASED: "Unreleased",
  NOT_FOR_SALE: "Not for Sale",
  PLEDGE: "Pledge",
};

/**
 * Why a Plot is restricted, for the tooltip on its badge. Not for Sale and
 * Pledge carry a compulsory reason somebody typed; Unreleased is not a decision
 * anybody made about this Plot, so it explains itself.
 */
const restrictionWhy = (plot: PlotRowView): string =>
  plot.restriction === "NOT_YET_RELEASED"
    ? "Prepared but never made Available."
    : (plot.restrictionReason ?? "No reason recorded.");

const EXTENSION_STATUS_LABEL: Record<string, string> = {
  PENDING: "waiting approval",
  APPROVED: "approved",
  REJECTED: "rejected",
};

// One width for every row action, so two buttons on a row are the same
// button twice over rather than one wider than the other. Longer labels
// still grow past it.
/*
 * The action column is one fixed box on every row, and whatever is in it
 * divides that box evenly. One button fills the whole width; two take half
 * each with the gap between them. So a row with Cancel and Book ends exactly
 * where a row with Make Available ends, and the column has one edge instead of
 * one per row. Width lives here and nowhere else.
 */
const SOLD = new Set(["BOOKED", "PAYMENT_COMPLETED", "DELIVERED"]);
/** Make Available is green — the colour Available itself wears (owner, 28 Oct 2026). */
const MAKE_AVAILABLE = "bg-emerald-600 text-white hover:bg-emerald-600/90";
const rowActions = "flex w-28 items-center gap-1.5 max-md:w-36";
const rowButton = "h-7 flex-1 basis-0 px-1.5 text-[11px] max-md:h-9 max-md:text-xs";

// Status is a column, so its pills are one width — a ragged edge that changes
// shape with the length of the word inside it is not a column. The width fits
// "Payment Completed" on one line, so no pill wraps into two. Every screen says
// Waiting Approval — a Plot, a Booking Request and an Acquisition are all
// waiting on the same kind of decision.
const statusBadge = "w-[9rem] max-lg:w-[7.5rem] max-md:w-auto justify-center whitespace-nowrap text-center leading-tight";

/** Filters sit inline and size to their content, unlike a form field. */
const filterClass =
  "h-9 w-auto rounded-lg border border-input bg-card px-3 text-sm max-md:h-10 max-md:min-w-0 max-md:flex-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40";


/** PRD §16.2 Plot Types, written the way a person reads them. */
const PLOT_TYPE_LABEL: Record<string, string> = {
  RESIDENTIAL: "Residential",
  COMMERCIAL: "Commercial",
  INFORMAL_SECTOR: "Informal Sector",
  // Owner, 25 Nov / 2 Dec 2026 — farm land sold as Plots.
  AGRICULTURAL: "Agricultural",
};

const SIDES = ["NORTH", "EAST", "SOUTH", "WEST"] as const;
const BOUNDARY_KINDS = [
  "ROAD",
  "PLOT",
  "COMMERCIAL",
  "INFORMAL_SECTOR",
  "PARK",
  "PARKING",
  "PATH",
  "FACILITIES",
  "PUBLIC_UTILITY",
  "OTHER",
] as const;

const BOUNDARY_KIND_LABEL: Record<string, string> = {
  ROAD: "Road",
  PLOT: "Plot",
  COMMERCIAL: "Commercial",
  INFORMAL_SECTOR: "Informal Sector",
  PARK: "Park / Playground",
  PLAYGROUND: "Park / Playground",
  PARKING: "Parking",
  PATH: "Path",
  FACILITIES: "Facilities",
  PUBLIC_UTILITY: "Public Utility",
  OTHER: "Other Land",
};

function emptyBoundaries(): BoundaryRow[] {
  return SIDES.map((side) => ({ side, kind: "PLOT", roadWidthFt: "", reference: "" }));
}

/**
 * The live read-out beside Width and Length. It calls the same two domain rules
 * the server calls on save, so what the grid shows and what is stored cannot
 * drift apart — and a bad row says why instead of silently showing nothing.
 */
type Preview = {
  areaSqFt: string;
  areaSqYd: string;
  areaSqM: string;
  plc: string;
  issue: string | null;
};

/**
 * A Plot side's box (owner, 18 Nov 2026): 40 shows 40', ' steps to the inches,
 * " after the mark makes it inches only. typeDimension decides; this puts the
 * caret back where it said, since React would otherwise leave it at the end.
 */
const sizeChange = (value: string, set: (value: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
  const el = e.currentTarget;
  const next = typeDimension(value, el.value, el.selectionStart ?? el.value.length);
  set(next.value);
  requestAnimationFrame(() => el.setSelectionRange(next.caret, next.caret));
};

/* Irregular Plot sides (owner, 2 Dec 2026): North, East, South, West, and Other for a fifth;
   Other 2 for a sixth (owner, 8 Dec 2026) — with Other, a stepped corner. [key, letter in the
   grid box, name above the dialog box]. */
const SIDE_BOXES = [
  ["northFt", "N", "North"],
  ["eastFt", "E", "East"],
  ["southFt", "S", "South"],
  ["westFt", "W", "West"],
  ["otherFt", "O", "Other"],
  ["other2Ft", "O2", "Other 2"],
] as const;
/** What each box is, for its tooltip. */
const SIDE_HELP: Record<(typeof SIDE_BOXES)[number][0], string> = {
  northFt: "North side",
  eastFt: "East side",
  southFt: "South side",
  westFt: "West side",
  otherFt: "Other: the slant across the cut corner (N, E, S, W stay full); with Other 2, the step's East-West edge",
  other2Ft: "Other 2: with Other, the corner is a step — Other 2 is its North-South edge, and N, E, S, W are each edge as it runs",
};
/** otherCorner: the corner Other cuts, "" until chosen (owner, 2 Dec 2026). */
type SideTexts = Record<(typeof SIDE_BOXES)[number][0], string> & { otherCorner: string };
const NO_SIDES: SideTexts = { northFt: "", eastFt: "", southFt: "", westFt: "", otherFt: "", other2Ft: "", otherCorner: "" };
const anySide = (sides: SideTexts) => SIDE_BOXES.some(([key]) => sides[key].trim() !== "");
const parsedSides = (sides: SideTexts): PlotSideLengths => ({
  ...Object.fromEntries(SIDE_BOXES.map(([key]) => [key, parseDimension(sides[key]) || undefined])),
  otherCorner: (sides.otherCorner || undefined) as PlotSideLengths["otherCorner"],
});

/** The side boxes, typed like Width and Length (40'6"); with Other, which corner it cuts, and Other 2. */
function SideBoxes({
  sides,
  onChange,
  className,
  inline = false,
}: {
  sides: SideTexts;
  onChange: (sides: SideTexts) => void;
  className: string;
  /** Prepare Inventory grid (owner, 2 Dec 2026): all on one line — the side's letter inside its box, the corner beside Other. */
  inline?: boolean;
}) {
  // On one line the picker gets its own 4rem: given straight to the select, w-16 lost to the
  // box class's w-full and the picker took the whole row, squeezing the five boxes to nothing.
  const picker = sides.otherFt.trim() !== "" && (
    <select
      aria-label="Corner the Other side cuts"
      className={`${className} ${inline ? "" : "col-start-5 max-md:[grid-column:5/span_2]"} px-0.5 text-[11px]`}
      value={sides.otherCorner}
      onChange={(e) => onChange({ ...sides, otherCorner: e.target.value })}
    >
      <option value="">Corner</option>
      {Object.entries(CORNER_LABEL).map(([value, label]) => (
        <option key={value} value={value}>{label}</option>
      ))}
    </select>
  );
  const corner = inline && picker ? <span className="w-16 shrink-0">{picker}</span> : picker;
  // Other 2 (owner, 8 Dec 2026) only means something beside Other, so the grid row shows it then.
  const shown = SIDE_BOXES.filter(([key]) => key !== "other2Ft" || sides.otherFt.trim() !== "" || sides.other2Ft.trim() !== "");
  if (inline) {
    return (
      <div className="flex min-w-0 items-center gap-1">
        {shown.map(([key, short, name]) => (
          <label key={key} className="relative min-w-0 flex-1">
            <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-1.5 flex items-center text-[10px] font-semibold uppercase text-muted-foreground">
              {short}
            </span>
            <input
              className={`${className} ${key === "other2Ft" ? "pl-6" : "pl-4"}`}
              aria-label={key.startsWith("other") ? name : `${name} side`}
              title={SIDE_HELP[key]}
              value={sides[key]}
              onChange={sizeChange(sides[key], (v) => onChange({ ...sides, [key]: v }))}
            />
          </label>
        ))}
        {corner}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-6 gap-1">
      {/* The corner comes first in the reading order only once Other is typed: it sits under the boxes. */}
      {/* Owner, 2 Dec 2026: each box keeps its side's short name above it, so a filled box still
          says which side it is (the placeholder disappears once typed). */}
      {SIDE_BOXES.map(([key, short, name]) => (
        <label key={key} className="grid min-w-0 gap-0.5">
          <span aria-hidden="true" className="text-center text-[10px] font-semibold uppercase leading-none text-muted-foreground">{key.startsWith("other") ? name : short}</span>
          <input
            className={className}
            aria-label={key.startsWith("other") ? name : `${name} side`}
            // Owner, 2 Dec 2026 (entry B): N, E, S, W are the full sides; Other is the slant across the cut corner.
            // Owner, 8 Dec 2026: Other + Other 2 make a step instead, and every box is its edge as it runs.
            title={SIDE_HELP[key]}
            value={sides[key]}
            onChange={sizeChange(sides[key], (v) => onChange({ ...sides, [key]: v }))}
          />
        </label>
      ))}
      {/* Small, under the Other box only, short corner names (owner, 2 Dec 2026). */}
      {corner}
    </div>
  );
}

function derivePreview(
  row: { widthFt: string; lengthFt: string; exactAreaSqFt: string; exactAreaReason: string; sides?: SideTexts },
  boundaries: readonly BoundaryRow[],
  components: readonly { category: string; threshold: string | null; percent: string }[]
): Preview {
  const blank: Preview = { areaSqFt: "—", areaSqYd: "—", areaSqM: "—", plc: "—", issue: null };

  // Every area reads to two decimals (owner, 18 Nov 2026); the saved figure keeps four.
  const conv = (d: { toDecimalPlaces(n: number): { toString(): string } }) =>
    formatQuantity(d.toDecimalPlaces(2).toString());

  let areas: ReturnType<typeof calculateAreas> | null = null;
  const parsedWidth = parseDimension(row.widthFt);
  const parsedLength = parseDimension(row.lengthFt);
  const sided = row.sides !== undefined && anySide(row.sides);
  try {
    areas = row.exactAreaSqFt
      ? calculateAreas({
          kind: "EXACT",
          exactAreaSqFt: row.exactAreaSqFt,
          reason: row.exactAreaReason || "pending",
        })
      : sided
        ? calculateAreas({ kind: "SIDES", sides: parsedSides(row.sides!) })
        : parsedWidth && parsedLength
          ? calculateAreas({ kind: "REGULAR", widthFt: parsedWidth, lengthFt: parsedLength })
          : null;
  } catch (e) {
    // The sides' own reason ("Choose the corner the Other side cuts…") says what to do next.
    return { ...blank, issue: sided ? (e instanceof Error ? e.message : "Check the sides") : "Check Width and Length" };
  }

  const measured = areas
    ? { areaSqFt: conv(areas.areaSqFt), areaSqYd: conv(areas.areaSqYd), areaSqM: conv(areas.areaSqM) }
    : { areaSqFt: "—", areaSqYd: "—", areaSqM: "—" };

  // No PLC configured charges nothing (owner, 24 Nov 2026).
  if (components.length === 0) {
    return { ...measured, plc: formatPercent("0"), issue: null };
  }

  // A Road whose width has not been typed yet is unfinished, not wrong. The
  // snapshot refuses it — correctly, because a band cannot be decided without a
  // width — but showing that refusal the instant Custom is picked scolds the
  // operator for not having typed something they are about to type. Save still
  // validates: prepareInventory builds the same snapshot on the server.
  if (boundaries.some((b) => b.kind === "ROAD" && !String(b.roadWidthFt ?? "").trim())) {
    return { ...measured, plc: "—", issue: null };
  }

  try {
    const effective = buildPlcSnapshot(
      boundaries.map((b) => ({
        side: b.side,
        kind: b.kind,
        roadWidthFt: parseDimension(b.roadWidthFt ?? "") || null,
      })) as Boundary[],
      components as PlcComponentRule[]
    );
    return { ...measured, plc: formatPercent(effective.totalPercent.toString()), issue: null };
  } catch (error) {
    return {
      ...measured,
      plc: "—",
      issue: error instanceof Error ? error.message : "Charge unavailable",
    };
  }
}

/** What the side's second field is asking for, so it is never an unlabelled box. */
const REFERENCE_LABEL: Record<string, string> = {
  ROAD: "Road width ft",
  PLOT: "Plot no.",
  COMMERCIAL: "Commercial no.",
  INFORMAL_SECTOR: "Sector no.",
  PARK: "Park no.",
  PLAYGROUND: "Ground no.",
  PARKING: "Parking no.",
  PATH: "Path no.",
  FACILITIES: "Facility no.",
  PUBLIC_UTILITY: "Utility no.",
  OTHER: "Reference",
};

const SIDE_NAME: Record<string, string> = {
  NORTH: "North",
  EAST: "East",
  SOUTH: "South",
  WEST: "West",
};

/**
 * One side of one Plot: what it faces, and the one detail that kind carries.
 * Road width is the only compulsory detail — it decides the band.
 *
 * Two layouts, because the two callers have opposite constraints. The dialog
 * has width to spare and gets a labelled row; the bulk grid does not, and gets
 * a compact one. Both give the kind select a floor width: it is the field that
 * says what the side *is*, and it must never be the one that collapses.
 */
function SideControl({
  boundary,
  onChange,
  layout = "row",
  plcComponents = [],
}: {
  boundary: BoundaryRow;
  onChange: (patch: Partial<BoundaryRow>) => void;
  layout?: "row" | "inline";
  plcComponents?: Array<{ category: string; threshold: string | null; percent: string; remark?: string | null }>;
}) {
  const detailLabel = REFERENCE_LABEL[boundary.kind] ?? "Reference";
  const isRoad = boundary.kind === "ROAD";
  const roads = plcComponents.filter((c) => c.category === "ROAD_WIDTH");
  const hasPreconfiguredRoads = isRoad && roads.length > 0;

  const selectedRoad = roads.find(
    (r) =>
      r.threshold &&
      Number(r.threshold) === Number(parseDimension(boundary.roadWidthFt ?? "")) &&
      (r.remark || "") === (boundary.reference || "")
  );

  const isCustomRoad = isRoad && !selectedRoad;

  const kindSelect = (
    <select
      className={`${inputClass} min-w-0`}
      aria-label={`${boundary.side.toLowerCase()} boundary`}
      value={boundary.kind}
      onChange={(e) => {
        const nextKind = e.target.value;
        onChange({
          kind: nextKind,
          roadWidthFt: nextKind === "ROAD" ? "" : undefined,
          reference: "",
        });
      }}
    >
      {BOUNDARY_KINDS.map((kind) => (
        <option key={kind} value={kind}>
          {BOUNDARY_KIND_LABEL[kind]}
        </option>
      ))}
    </select>
  );

  const detailInput = (
    <input
      className={`${inputClass} min-w-0`}
      inputMode={isRoad ? "decimal" : undefined}
      // The label column this replaces said exactly this, in the same row, for
      // every one of the four sides.
      placeholder={isRoad ? "Width ft" : detailLabel}
      aria-label={
        isRoad
          ? `${boundary.side.toLowerCase()} road width in feet`
          : `${boundary.side.toLowerCase()} side reference`
      }
      value={isRoad ? (boundary.roadWidthFt ?? "") : (boundary.reference ?? "")}
      onChange={
        isRoad
          ? sizeChange(boundary.roadWidthFt ?? "", (v) => onChange({ roadWidthFt: v }))
          : (e) => onChange({ reference: e.target.value.toUpperCase() })
      }
    />
  );

  const roadSelect = hasPreconfiguredRoads && (
    <select
      className={`${inputClass} min-w-0`}
      value={selectedRoad ? `${selectedRoad.threshold}|${selectedRoad.remark || ""}` : "custom"}
      onChange={(e) => {
        const val = e.target.value;
        if (val === "custom") {
          onChange({ roadWidthFt: "", reference: "" });
        } else {
          const [threshold, remark] = val.split("|");
          onChange({
            roadWidthFt: threshold,
            reference: remark || "",
          });
        }
      }}
    >
      <option value="custom">Custom</option>
      {roads.map((r, ri) => {
        const pct = r.percent.includes(".") ? r.percent.replace(/0+$/, "").replace(/\.$/, "") : r.percent;
        const nameStr = r.remark ? `${r.remark} (${r.threshold}ft, ${pct}%)` : `Road ${r.threshold}ft (${pct}%)`;
        return (
          <option key={ri} value={`${r.threshold}|${r.remark || ""}`}>
            {nameStr}
          </option>
        );
      })}
    </select>
  );

  if (layout === "inline") {
    return (
      <div className="flex items-start gap-2 px-3 py-2 min-w-0">
        {/* Side letter badge - darker & bolder for clarity */}
        <span
          title={`${SIDE_NAME[boundary.side]} Boundary`}
          className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded text-[10px] font-bold text-foreground bg-secondary border border-border select-none"
        >
          {boundary.side.charAt(0)}
        </span>
        {/* Controls stacked */}
        <div className="flex flex-col gap-1 min-w-0 flex-1">
          <select
            className="h-7 w-full max-md:h-9 rounded-md border border-border bg-card px-2 text-xs font-medium text-foreground focus:outline-none focus:ring-1 focus:ring-ring transition-colors"
            aria-label={`${boundary.side.toLowerCase()} boundary`}
            value={boundary.kind}
            onChange={(e) => {
              const nextKind = e.target.value;
              onChange({
                kind: nextKind,
                roadWidthFt: nextKind === "ROAD" ? "" : undefined,
                reference: "",
              });
            }}
          >
            {BOUNDARY_KINDS.map((kind) => (
              <option key={kind} value={kind}>{BOUNDARY_KIND_LABEL[kind]}</option>
            ))}
          </select>
          {/* Two lines, never three: a Custom road puts its width beside the
              PLC select rather than under it, so choosing Custom does not make
              this side taller than the three next to it. */}
          {isRoad && hasPreconfiguredRoads ? (
            <div className="flex items-center gap-1 min-w-0">
              <select
                className="h-7 min-w-0 flex-1 max-md:h-9 rounded-md border border-border bg-card px-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring transition-colors"
                value={selectedRoad ? `${selectedRoad.threshold}|${selectedRoad.remark || ""}` : "custom"}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "custom") {
                    onChange({ roadWidthFt: "", reference: "" });
                  } else {
                    const [threshold, remark] = val.split("|");
                    onChange({ roadWidthFt: threshold, reference: remark || "" });
                  }
                }}
              >
                <option value="custom">Custom</option>
                {roads.map((r, ri) => {
                  const pct = r.percent.includes(".") ? r.percent.replace(/0+$/, "").replace(/\.$/, "") : r.percent;
                  const nameStr = r.remark ? `${r.remark} (${r.threshold}ft, ${pct}%)` : `Road ${r.threshold}ft (${pct}%)`;
                  return <option key={ri} value={`${r.threshold}|${r.remark || ""}`}>{nameStr}</option>;
                })}
              </select>
              {isCustomRoad && (
                <input
                  className="h-7 w-14 shrink-0 max-md:h-9 rounded-md border border-border bg-card px-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring transition-colors"
                  inputMode="decimal"
                  placeholder="ft"
                  aria-label={`${boundary.side.toLowerCase()} road width in feet`}
                  value={boundary.roadWidthFt ?? ""}
                  onChange={sizeChange(boundary.roadWidthFt ?? "", (v) => onChange({ roadWidthFt: v }))}
                />
              )}
            </div>
          ) : (
            <input
              className="h-7 w-full max-md:h-9 rounded-md border border-border bg-card px-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring transition-colors"
              inputMode={isRoad ? "decimal" : undefined}
              placeholder={isRoad ? "Width ft" : detailLabel}
              value={isRoad ? (boundary.roadWidthFt ?? "") : (boundary.reference ?? "")}
              onChange={
                isRoad
                  ? sizeChange(boundary.roadWidthFt ?? "", (v) => onChange({ roadWidthFt: v }))
                  : (e) => onChange({ reference: e.target.value.toUpperCase() })
              }
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[3.25rem_1fr_1fr] items-center gap-1.5">
      <span className="text-xs font-medium text-foreground">{SIDE_NAME[boundary.side]}</span>
      {kindSelect}
      {hasPreconfiguredRoads ? (
        <div className="flex w-full items-center gap-1 min-w-0">
          {roadSelect}
          {isCustomRoad && React.cloneElement(detailInput, { id: `${boundary.side}-detail`, className: "h-9 w-16 shrink-0 rounded-lg border border-input bg-card px-2 text-xs max-md:h-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40" })}
        </div>
      ) : (
        React.cloneElement(detailInput, { id: `${boundary.side}-detail` })
      )}
    </div>
  );
}

/**
 * What this Plot was held for before, beside the field asking why it is being
 * held now. A Plot held and let go three times is worth knowing about before
 * holding it a fourth, and the reason was already being recorded — it just had
 * nowhere to be read.
 */
function PastHolds({ rows }: { rows: PlotRowView["pastHolds"] }) {
  const withReason = rows.filter((r) => r.reason?.trim());
  if (withReason.length === 0) return null;

  return (
    <div className="rounded-xl border border-border/60 bg-secondary px-3 py-2">
      <p className="text-[11px] font-medium text-muted-foreground">Held before on this Plot</p>
      <ul className="mt-1 space-y-0.5">
        {withReason.map((r, i) => (
          <li key={i} className="text-[11px] text-foreground">
            <span className="text-muted-foreground">
              {formatIst(r.at)} · {r.actorRef} ·{" "}
            </span>
            {r.reason}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Why this Hold exists and why it has been extended before, beside the field
 * asking for one more reason.
 *
 * A further extension is Admin's decision (PRD §8.5), and deciding it against
 * nothing is deciding it blind. Every reason here was already being recorded —
 * on the Hold's own PlotEvent and on each HoldExtensionRequest — with nowhere
 * to be read at the moment it mattered.
 */
function HoldHistory({ plot }: { plot: PlotRowView }) {
  const extensions = plot.hold?.extensions ?? [];
  // The newest HOLD_CREATED event on this Plot is this Hold's own reason.
  const held = plot.pastHolds.find((h) => h.reason?.trim());
  if (extensions.length === 0 && !held) return null;

  return (
    <div className="rounded-xl border border-border/60 bg-secondary px-3 py-2">
      <p className="text-[11px] font-medium text-muted-foreground">This Hold so far</p>
      <ul className="mt-1 space-y-1">
        {extensions.map((e, i) => (
          <li key={i} className="text-[11px] text-foreground">
            <span className="text-muted-foreground">
              {formatIst(e.at)} · {e.byRef} · +
              {e.hours % 24 === 0 ? `${e.hours / 24} ${e.hours === 24 ? "day" : "days"}` : `${e.hours}h`} ·{" "}
              {EXTENSION_STATUS_LABEL[e.status] ?? e.status} ·{" "}
            </span>
            {e.reason}
            {e.decisionNote && (
              <span className="block text-muted-foreground">
                {e.decidedByRef}: {e.decisionNote}
              </span>
            )}
          </li>
        ))}
        {held && (
          <li className="text-[11px] text-foreground">
            <span className="text-muted-foreground">
              {formatIst(held.at)} · {held.actorRef} · held ·{" "}
            </span>
            {held.reason}
          </li>
        )}
      </ul>
    </div>
  );
}

/** The three derived areas, shown together because they are one measurement. */
function AreaReadout({ preview }: { preview: Preview }) {
  return (
    <div className="tabular-nums">
      <p className="text-sm font-semibold text-foreground">
        {preview.areaSqFt}
        <span className="ml-1 text-[10px] font-normal text-muted-foreground">sq ft</span>
      </p>
      <p className="text-[11px] text-muted-foreground">
        {preview.areaSqYd} sq yd · {preview.areaSqM} sq m
      </p>
    </div>
  );
}

function statusVariant(status: string) {
  if (status === "AVAILABLE") return "success" as const;
  if (status === "PAYMENT_COMPLETED") return "purple" as const;
  if (status === "HOLD") return "warning" as const;
  if (status === "NOT_AVAILABLE") return "outline" as const;
  return "info" as const;
}


export default function PlotsClient({
  role,
  actorName,
  staffAccountId,
  rows,
  holdRequests,
  projects,
  people,
  members,
  bookable,
  pendingBookings,
  completedBookings,
  staffRef,
  permissions,
  initialProject,
  initialStatus,
  initialPlotId,
  initialOpen,
  forPerson,
}: {
  role: StaffRole;
  actorName: string;
  staffAccountId: string;
  rows: PlotRowView[];
  holdRequests: HoldRequestView[];
  projects: ProjectView[];
  /** A Project id from ?project=, or "ALL". */
  initialProject: string;
  /** A Plot status from ?status=, or "ALL". */
  initialStatus: string;
  /** From a Plot's own page: ?plot= narrows the list to it, ?open= starts an action on it. */
  initialPlotId: string | null;
  initialOpen: string | null;
  /** From ?for= on a Customer profile: Hold and Book open with this person chosen. */
  forPerson: { personId: string; label: string } | null;
  people: PersonView[];
  /** Active Members only — the Hold By list, and the Booking form's Sold By. */
  members: MemberView[];
  bookable: BookableView[];
  /** The one pending request per Plot waiting for approval, keyed by Plot id. */
  pendingBookings: Record<string, BookingRowView>;
  /** Paid in full and waiting on Allotment or Registry, keyed by Plot id. */
  completedBookings: Record<string, BookingRowView>;
  staffRef: string;
  permissions: {
    makeAvailable: boolean;
    hold: boolean;
    extend: boolean;
    decideExtension: boolean;
    setup: boolean;
    reviewRequests: boolean;
    book: boolean;
    decideBooking: boolean;
    recordFinalBuyers: boolean;
    recordCompletion: boolean;
  };
}) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [projectFilter, setProjectFilter] = React.useState(initialProject);
  const [statusFilter, setStatusFilter] = React.useState(initialStatus);
  // The Action column groups the rows by the status that decides their
  // buttons. Off by default, because the plain list is plot order and that is
  // how inventory is read out on site.
  const [grouped, setGrouped] = React.useState(false);
  const [search, setSearch] = React.useState(
    () => rows.find((r) => r.id === initialPlotId)?.plotNumber ?? ""
  );
  // The Booking form's Customer rows: personId "" until picked, "NEW" for a
  // buyer typed on the form. The first row is the Primary, always.
  const [holdParties, setHoldParties] = React.useState<PartyInput[]>([]);
  const startHoldParties = () =>
    setHoldParties([{ personId: forPerson?.personId ?? "", role: "PRIMARY", sharePercent: "" }]);
  // Who got the Hold done, in the Booking form's own three answers. The 3%
  // Club is the default because it is what "the company closed it" means.
  const [holdSourceType, setHoldSourceType] =
    React.useState<SoldByType>("THREE_PERCENT_CLUB");
  const [holdSourcePerson, setHoldSourcePerson] = React.useState("");
  const [dialog, setDialog] = React.useState<
    | { kind: "HOLD"; plot: PlotRowView }
    | { kind: "AVAILABLE"; plot: PlotRowView; thenHold?: boolean }
    | { kind: "CANCEL_HOLD"; plot: PlotRowView }
    | { kind: "EXTEND"; plot: PlotRowView }
    | { kind: "DECIDE_REQUEST"; request: HoldRequestView; approve: boolean }
    | { kind: "DECIDE_EXTENSION"; plot: PlotRowView; approve: boolean }
    | { kind: "BOOK"; plot: PlotRowView }
    | { kind: "REVIEW"; row: BookingRowView }
    | { kind: "DELIVER"; row: BookingRowView }
    | null
  >(() => {
    // Opened from the Plot's own page. Only what that row would itself offer is
    // opened — the same status and permission tests as its buttons.
    const plot = rows.find((r) => r.id === initialPlotId);
    if (!plot) return null;
    switch (initialOpen) {
      case "HOLD":
        return plot.status === "AVAILABLE" && permissions.hold ? { kind: "HOLD", plot } : null;
      case "AVAILABLE":
        return plot.status === "NOT_AVAILABLE" && permissions.makeAvailable ? { kind: "AVAILABLE", plot } : null;
      case "AVAILABLE_HOLD":
        return plot.status === "NOT_AVAILABLE" && permissions.makeAvailable && permissions.hold
          ? { kind: "AVAILABLE", plot, thenHold: true }
          : null;
      case "DELIVER":
        return plot.status === "PAYMENT_COMPLETED" &&
          completedBookings[plot.id] &&
          permissions.recordFinalBuyers &&
          permissions.recordCompletion
          ? { kind: "DELIVER", row: completedBookings[plot.id] }
          : null;
      case "EXTEND":
        return plot.hold && !plot.hold.pendingExtension && permissions.extend ? { kind: "EXTEND", plot } : null;
      case "CANCEL_HOLD":
        return plot.status === "HOLD" && plot.hold && permissions.hold ? { kind: "CANCEL_HOLD", plot } : null;
      case "BOOK":
        return permissions.book && bookable.some((p) => p.id === plot.id) ? { kind: "BOOK", plot } : null;
      default:
        return null;
    }
  });

  // The Booking behind a row — its submitted snapshot for a review, its parties
  // for final buyers. Too much to ship with every inventory row, so it is
  // fetched when one Booking is actually opened.
  const [bookingDetail, setBookingDetail] = React.useState<BookingDetail | null>(null);

  // Deliver opened straight from the Plot's page needs its Booking's parties,
  // which a click on the row would have fetched.
  React.useEffect(() => {
    if (dialog?.kind === "DELIVER") loadBookingDetail(dialog.row.id).then(setBookingDetail);
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Members are Active by construction here, so this is the whole test. */
  const activeMemberPersonIds = React.useMemo(
    () => new Set(members.map((m) => m.personId)),
    [members]
  );
  // A Plot can read as Available and still not be bookable — a restriction, or
  // a Project not yet active. The form is built from `bookable`, so the button
  // only offers what the form can actually open on.
  const bookablePlotIds = React.useMemo(() => new Set(bookable.map((p) => p.id)), [bookable]);
  const customerOptions = React.useMemo(
    () =>
      people
        .filter((p) => p.customerId)
        .map((p) => ({ id: p.id, label: personLabel(p) })),
    [people]
  );

  // Booked, Payment Completed and Delivered Plots are the Bookings page's
  // (owner, 28 Oct 2026). A Buyback returns its Plot to Available, so it comes
  // back here by itself.
  const visible = rows.filter(
    (r) =>
      !SOLD.has(r.status) &&
      (projectFilter === "ALL" || r.projectId === projectFilter) &&
      (statusFilter === "ALL" || r.status === statusFilter) &&
      (search.trim() === "" ||
        `${r.plotNumber} ${r.project} ${r.hold?.heldForName ?? ""}`
          .toLowerCase()
          .includes(search.trim().toLowerCase()))
  );

  /**
   * The status a row actually shows, which is not always the Plot's own — the
   * Plots of a Project that is not live show as Not Available. The grouping
   * follows what is on the screen, so one function answers for the row and for
   * the group it lands in.
   */
  const shownFor = (plot: PlotRowView) =>
    displayStatus(
      plot.status as PlotStatus,
      projects.find((p) => p.id === plot.projectId)?.status as ProjectStatus | undefined
    );

  // Grouped: every row that takes the same action sits with its own kind. The
  // sort is stable, so plot order survives inside a group and the ungrouped
  // list is left exactly as it was.
  const ordered = grouped
    ? [...visible].sort((a, b) => statusRank(shownFor(a).status) - statusRank(shownFor(b).status))
    : visible;

  const groupCounts = new Map<string, number>();
  for (const plot of ordered) {
    const status = shownFor(plot).status;
    groupCounts.set(status, (groupCounts.get(status) ?? 0) + 1);
  }

  async function run(action: () => Promise<ActionResult>) {
    if (busy) return false;
    setBusy(true);
    setNotice(null);
    const result = await safely(action);
    setBusy(false);
    setNotice(
      result.ok
        ? { kind: "ok", text: result.message ?? "Done." }
        : { kind: "error", text: result.error }
    );
    if (result.ok) {
      setDialog(null);
      router.refresh();
    }
    return result.ok;
  }

  const newKey = () => globalThis.crypto.randomUUID();

  return (
    // The refusal shows inside the open dialog; behind it, nobody saw it.
    <ModalError.Provider value={notice?.kind === "error" ? notice.text : null}>
    <AppShell role={role} actorName={actorName} staffAccountId={staffAccountId}>
      <div className="mx-auto max-w-6xl space-y-4">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Plot Inventory</h1>
            {forPerson && (
              <p className="mt-1 text-xs text-muted-foreground">
                For <span className="font-semibold text-foreground">{forPerson.label}</span> — press
                Hold or Book on a Plot.
              </p>
            )}
          </div>
          {permissions.setup && (
            <Button size="sm" variant="gradient" asChild>
              <Link href="/plots/prepare">
                <Plus className="mr-1 h-4 w-4" /> Prepare Inventory
              </Link>
            </Button>
          )}
        </header>

        <div className="flex flex-wrap items-center gap-2">
          <select
            className={filterClass}
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            aria-label="Filter by Project"
          >
            <option value="ALL">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            className={filterClass}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
          >
            <option value="ALL">All statuses</option>
            {/* Inventory statuses only. Waiting Approval onwards is a Booking's
                state, and the Bookings page filters by it. */}
            {(["AVAILABLE", "NOT_AVAILABLE", "HOLD"] as const).map((value) => (
              <option key={value} value={value}>
                {STATUS_LABEL[value]}
              </option>
            ))}
          </select>
          {/* Takes what the filters leave, so the row ends where the table does. */}
          <div className="relative min-w-52 flex-1 max-md:basis-full">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" />
            <Input
              className="h-9 pl-9 max-md:h-10"
              aria-label="Search Plots"
              placeholder="Search Plot Number or Customer"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {notice && (
          <Card
            className={`p-4 ${
              notice.kind === "ok"
                ? "border-emerald-500/40 bg-emerald-500/5"
                : "border-destructive/40 bg-destructive/5"
            }`}
          >
            <p
              role="status"
              className={`flex items-start gap-2 text-sm ${
                notice.kind === "ok" ? "text-emerald-700" : "text-destructive"
              }`}
            >
              {notice.kind === "ok" ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <span>{notice.text}</span>
            </p>
          </Card>
        )}

        {visible.length === 0 ? (
          <Card className="p-10 text-center">
            <p className="text-sm font-semibold">No Plots match these filters.</p>
            <p className="mt-1 text-xs font-medium text-foreground">
              {rows.length === 0
                ? permissions.setup
                  ? "Use Prepare Inventory to add Plots to a Project."
                  : "Inventory has not been prepared yet."
                : "Clear a filter to see more inventory."}
            </p>
          </Card>
        ) : (
          <div className="overflow-x-auto">
            <table className="phone-list w-full border-collapse text-sm lg:min-w-[56rem]">
              <thead className="border-b border-border text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                <tr className="[&>th]:whitespace-nowrap [&>th]:px-2 [&>th]:py-2 lg:[&>th]:px-3">
                  <th>Plot · Type / Project</th>
                  <th className="w-[9.5rem] text-center md:max-lg:hidden">Size (W × L)</th>
                  <th className="text-center">Area</th>
                  <th className="text-center">Status</th>
                  <th className="text-center">Location</th>
                  <th className="w-[5rem] text-center md:max-lg:hidden">PLC</th>
                  {/* Clicking the column groups the rows by the status that
                      decides their buttons — every Available together, every
                      Hold together — because a list read for what to do next
                      is read one action at a time. Clicking again returns to
                      plot order. It orders what is on the screen; the filters
                      above still decide what is on it. */}
                  <th className="text-center">
                    <button
                      type="button"
                      onClick={() => setGrouped((on) => !on)}
                      aria-pressed={grouped}
                      title={grouped ? "Back to plot order" : "Group rows by status"}
                      className={`mx-auto inline-flex items-center gap-1 uppercase tracking-wide hover:text-primary ${
                        grouped ? "text-primary" : ""
                      }`}
                    >
                      Action
                      <ChevronsUpDown className="h-3 w-3" aria-hidden />
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {ordered.map((plot, index) => {
                  // What a held Plot can have done to it, in the order it would
                  // be wanted. `ends` is what makes the item read as the one
                  // that stops something, wherever it lands in the list.
                  const holdActions: Array<{ label: string; ends?: boolean; run: () => void }> =
                    plot.status !== "HOLD" || !plot.hold
                      ? []
                      : [
                          ...(permissions.extend && !plot.hold.pendingExtension
                            ? [
                                {
                                  label: "Extend Hold",
                                  run: () => setDialog({ kind: "EXTEND", plot }),
                                },
                              ]
                            : []),
                          // PRD §8.5 — a further extension is Admin's decision,
                          // and reviewing it never pauses the Hold expiry.
                          ...(plot.hold.pendingExtension && permissions.decideExtension
                            ? [
                                {
                                  label: "Approve extension",
                                  run: () =>
                                    setDialog({ kind: "DECIDE_EXTENSION", plot, approve: true }),
                                },
                                {
                                  label: "Reject extension",
                                  ends: true,
                                  run: () =>
                                    setDialog({ kind: "DECIDE_EXTENSION", plot, approve: false }),
                                },
                              ]
                            : []),
                          ...(permissions.hold
                            ? [
                                {
                                  label: "Cancel Hold",
                                  ends: true,
                                  run: () => setDialog({ kind: "CANCEL_HOLD", plot }),
                                },
                              ]
                            : []),
                        ];

                  // The row payload carries these as plain strings; the values
                  // are Prisma enums either way, so this is the boundary cast
                  // rather than a widening.
                  const shown = shownFor(plot);
                  const why = statusReason(plot, shown.because);
                  // No PLC version charges nothing: 0, not a dash. A dash is
                  // left for a charge that could not be worked out.
                  const plcShown = plot.plc ? `${Number(plot.plc.totalPercent).toFixed(2)}%` : plot.plcIssue ? "—" : "0.00%";
                  const charged = Number(plot.plc?.totalPercent ?? 0) > 0;
                  // DESIGN §9.3 — a Member Hold Request is about one Plot, so
                  // it is read and decided on that Plot's row, in queue order.
                  const requests = holdRequests.filter((r) => r.plotId === plot.id);
                  // Only the first row of a group carries the heading, and only
                  // while the rows are grouped at all.
                  const opensGroup =
                    grouped &&
                    (index === 0 || shownFor(ordered[index - 1]).status !== shown.status);
                  const groupCount = groupCounts.get(shown.status) ?? 0;
                  return (
                  <React.Fragment key={plot.id}>
                  {opensGroup && (
                    <tr>
                      <td
                        colSpan={7}
                        className="border-b border-border/60 bg-secondary px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground lg:px-3"
                      >
                        {STATUS_LABEL[shown.status] ?? shown.status}
                        <span className="ml-1.5 font-medium normal-case">
                          {groupCount} {groupCount === 1 ? "plot" : "plots"}
                        </span>
                      </td>
                    </tr>
                  )}
                  {/* One hairline under the row, which is the house rule:
                      chrome is separated by a line and a change of canvas,
                      never by elevation. The row used to be drawn as an
                      outlined card floating in a 2px gap, which made a table of
                      forty plots read as forty separate objects and left the
                      column headings hanging over nothing. */}
                  <tr
                    // One vertical alignment for the whole row. Status, PLC and
                    // the action were centred while Plot, Size, Area and
                    // Location hung from the top, so every column started on a
                    // different line.
                    className="h-14 border-b border-border/60 align-middle transition-colors hover:bg-secondary/50 [&>td]:px-2 [&>td]:py-2 lg:[&>td]:px-3"
                  >
                    {/* Owner 2 Nov — as on Buyback and Enquiries: Plot No. ·
                        Type, the Project under it (its code first, 18 Nov). */}
                    <td>
                      <Link
                        href={`/plots/${plot.id}`}
                        className="font-semibold text-primary hover:underline"
                      >
                        {plot.plotNumber}
                      </Link>
                      <span className="text-muted-foreground">
                        {" · "}
                        {PLOT_TYPE_LABEL[plot.plotType] ?? plot.plotType}
                      </span>
                      {/* On a tablet Size is folded in here and PLC under Location, so the Action stays on screen. */}
                      <span className="hidden text-xs tabular-nums md:max-lg:block">
                        {[formatPlotSize(plot.widthFt, plot.lengthFt), (plot.exactAreaSqFt || anySide(plot.sides) || !formatPlotSize(plot.widthFt, plot.lengthFt)) && "Irregular"].filter(Boolean).join(" · ")}
                      </span>
                      <span className="block text-xs">
                        {plot.projectCode} · {plot.project}
                      </span>
                    </td>
                    {/* The sides the Plot is measured by. An irregular Plot has
                        none — it carries an exact area instead, which the next
                        column already shows. */}
                    <td className="text-center tabular-nums md:max-lg:hidden">
                      {formatPlotSize(plot.widthFt, plot.lengthFt) ? (
                        // Width, the cross, length — three columns, not one
                        // string. A side that carries inches is wider than one
                        // that does not, so centring the whole size walks the
                        // × left and right down the column and grows the column
                        // to fit the longest row. Pinning the cross to the
                        // middle lines every row up on it and leaves the column
                        // one width.
                        <>
                          <span className="grid grid-cols-[1fr_auto_1fr] items-baseline gap-1.5 whitespace-nowrap font-semibold text-foreground max-md:inline-flex">
                            <span className="text-right">{formatDimension(plot.widthFt)}</span>
                            <span className="text-muted-foreground">×</span>
                            <span className="text-left">{formatDimension(plot.lengthFt)}</span>
                          </span>
                          {/* An Irregular Plot's W × L is its sides' average (owner, 2 Dec 2026). */}
                          {(plot.exactAreaSqFt || anySide(plot.sides)) && (
                            <span className="block text-[11px] font-medium text-muted-foreground max-md:ml-1.5 max-md:inline">Irregular</span>
                          )}
                        </>
                      ) : (
                        <span className="text-[11px] font-medium text-foreground">Irregular</span>
                      )}
                    </td>
                    {/* Area is what a Plot is bought by, so it carries weight.
                        Square metres are dropped: nobody quotes a plot in them
                        here, and the Plot's own page still has all three. */}
                    <td className="at-end at-line text-center tabular-nums">
                      {/* Both figures are quoted, so both are read at the same
                          size. Only the unit steps back. */}
                      <span className="block whitespace-nowrap font-semibold text-foreground">
                        {formatQuantity(plot.areaSqFt)}
                        <span className="ml-1 text-[11px] font-medium text-foreground">
                          sq ft
                        </span>
                      </span>
                      <span className="block whitespace-nowrap font-semibold text-foreground">
                        {formatQuantity(plot.areaSqYd)}
                        <span className="ml-1 text-[11px] font-medium text-foreground">
                          sq yd
                        </span>
                      </span>
                    </td>
                    <td className="at-end at-top text-center">
                      {/* One pill, not two. A restricted Plot is Not Available
                          by rule — plotReturnState keeps it there — so "Not
                          Available · Not for Sale" said the same thing twice
                          and buried the half that explains it. The restriction
                          takes the pill and the status is what it implies; the
                          reason is on hover. A Plot that is allocated keeps its
                          own status, because a Hold is not something a
                          restriction may hide.

                          Unreleased is a stage, Not for Sale and Pledge are
                          decisions that stop a sale — so only those two carry
                          the weight of the destructive tone. */}
                      <div className="flex flex-wrap items-center justify-center gap-1 max-md:justify-end">
                        {plot.restriction !== "NONE" && shown.status === "NOT_AVAILABLE" ? (
                          <Badge
                            variant={
                              plot.restriction === "NOT_YET_RELEASED" ? "outline" : "destructive"
                            }
                            title={restrictionWhy(plot)}
                            className={`${statusBadge} cursor-help decoration-dotted underline-offset-4 hover:underline`}
                          >
                            {RESTRICTION_REASON_LABEL[plot.restriction] ?? plot.restriction}
                          </Badge>
                        ) : (
                          <Badge
                            variant={statusVariant(shown.status)}
                            title={why ?? undefined}
                            className={`${statusBadge} ${
                              why ? "cursor-help decoration-dotted underline-offset-4 hover:underline" : ""
                            }`}
                          >
                            {STATUS_LABEL[shown.status] ?? shown.status}
                          </Badge>
                        )}
                      </div>
                      {shown.because && (
                        <span className="mt-1 block text-[11px] font-medium text-foreground">
                          {shown.because}
                        </span>
                      )}
                      {requests.map((r) => (
                        <span key={r.id} className="mt-1 block text-[11px] font-medium text-amber-800">
                          Hold Request #{r.queuePosition} · for{" "}
                          <PersonLink personId={r.buyerPersonId} name={r.buyer} /> · via{" "}
                          <PersonLink
                            personId={r.memberPersonId}
                            name={r.member.split(" · ")[0]}
                            as="member"
                          />
                          <span className="block text-muted-foreground">
                            Request expires {formatIstDateTime(r.expiresAt)}
                          </span>
                        </span>
                      ))}
                    </td>
                    {/* What the charge is for, not what it comes to. The
                        percentage is on the Plot's own page — a column of them
                        compares nothing useful, while "corner, park facing" is
                        what a Plot is picked by. This column takes the width the
                        action buttons were leaving empty.

                        plcIssue stays: that is not a detail, it is the reason
                        there is no charge at all.

                        The position comes from the sides alone, so it shows
                        with or without a PLC version (owner, 24 Nov 2026). */}
                    <td className="at-line text-center text-xs">
                      {/* One of the thirty names a position can have, not a
                          phrase assembled per row: the column is read down.
                          Every line is a name from the same catalogue — PARK
                          FACING is not a footnote to NORTH-WEST CORNER, so it
                          is not set smaller than it. */}
                      {locationChargeLabel(plot.boundaries as Boundary[]).map((line) => (
                        <span key={line} className="block font-medium text-foreground">
                          {line}
                        </span>
                      ))}
                      {plot.plcIssue && <span className="block text-[11px] text-amber-800">{plot.plcIssue}</span>}
                      <span className={`hidden tabular-nums md:max-lg:block ${charged ? "font-semibold" : ""}`}>PLC {plcShown}</span>
                    </td>
                    {/* Only a charge carries weight: down a column of zeros the 3.00% is what is looked for. */}
                    <td className={`text-center tabular-nums md:max-lg:hidden ${charged ? "font-semibold" : ""}`} data-label="PLC">
                      {plcShown}
                    </td>
                    <td className="at-end at-two w-px whitespace-nowrap">
                      {/* Three calls to action only (owner, 28 Oct 2026): Make
                          Available, Hold and Book. On a held Plot, Hold opens
                          what can be done to that Hold — Extend, an extension
                          decision, Cancel (red) — since nowhere else does it.
                          Review, Payment and Deliver are on the Booking page;
                          Hold Requests are decided on the Plot's page. */}
                      <div className={rowActions}>
                        {plot.status === "NOT_AVAILABLE" && permissions.makeAvailable && (
                          <Button
                            className={`${rowButton} ${MAKE_AVAILABLE}`}
                            onClick={() => setDialog({ kind: "AVAILABLE", plot })}
                          >
                            Make Available
                          </Button>
                        )}

                        {/* One other action, so no menu: a menu wrapping a
                            single item is worse than the item. */}
                        {plot.status === "AVAILABLE" && permissions.hold && (
                          <Button
                            className={rowButton}
                            onClick={() => {
                              startHoldParties();
                              setHoldSourceType("THREE_PERCENT_CLUB");
                              setHoldSourcePerson("");
                              setDialog({ kind: "HOLD", plot });
                            }}
                          >
                            Hold
                          </Button>
                        )}

                        {plot.status === "HOLD" && plot.hold && holdActions.length > 0 && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button className={rowButton}>Hold</Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start">
                              {holdActions.map((action) => (
                                <DropdownMenuItem
                                  key={action.label}
                                  onSelect={action.run}
                                  className={action.ends ? "text-red-700 focus:text-red-700" : ""}
                                >
                                  {action.label}
                                </DropdownMenuItem>
                              ))}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}

                        {/* A Booking may start from an Available Plot or from a
                            Hold — submitBookingRequest takes holdId as optional
                            and falls back to canAllocate. The form opens here:
                            every row has this button, so the Plot it starts on
                            is the row that was clicked, and it stays changeable
                            inside the form. */}
                        {permissions.book && bookablePlotIds.has(plot.id) && (
                          <Button
                            className={`${rowButton} bg-[hsl(var(--accent-book))] text-white hover:bg-[hsl(var(--accent-book))]/90`}
                            onClick={() => setDialog({ kind: "BOOK", plot })}
                          >
                            Book
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                  </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {dialog?.kind === "HOLD" && (
        <ConfirmDialog
          title="Hold Plot"
          // Its two questions sit side by side, as on Start Booking, so nothing scrolls.
          width="w-[min(50rem,96vw)] max-h-[calc(100dvh-1rem)]"
          plot={dialog.plot}
          busy={busy}
          onClose={() => setDialog(null)}
          fields={
            <>
              {/* Owner, 11 Nov 2026 — the Booking form's own Customer rows. A
                  walk-in typed here is issued a Customer ID by the same
                  match-or-create the Enquiry form uses — placing the Hold is
                  what makes one. */}
              <div className="grid gap-3 md:grid-cols-2">
                <CustomerParties parties={holdParties} setParties={setHoldParties} people={people} />

                {/* Two questions, in the order they are asked on the phone: who
                    it is for, and on whose asking. Kind and person are their own
                    rows: a Hold placed for a Customer by a Member is two people,
                    and squeezing the second onto the tail of a dropdown read as
                    one. */}
                <FormSection title="Requested By">
                  <Choice
                    label="Requested By"
                    value={holdSourceType}
                    onChange={(next) => {
                      setHoldSourceType(next);
                      setHoldSourcePerson("");
                    }}
                    options={[
                      ["THREE_PERCENT_CLUB", "3% Club"],
                      ["MEMBER", "Member"],
                      ["CUSTOMER", "Customer"],
                    ]}
                  />

                  {holdSourceType !== "THREE_PERCENT_CLUB" && (
                    <Field label={holdSourceType === "MEMBER" ? "Which Member" : "Which Customer"}>
                      <PersonPicker
                        required
                        value={holdSourcePerson}
                        onChange={setHoldSourcePerson}
                        placeholder={
                          holdSourceType === "MEMBER"
                            ? "Search by Member ID or name"
                            : "Search by Customer ID, name or mobile"
                        }
                        // Only what the row above it says. `members` is Active
                        // Members by construction, and an Active Member is kept out
                        // of the Customer list because the credit would have to be
                        // recorded as Member anyway (PRD §6.7).
                        options={
                          holdSourceType === "MEMBER"
                            ? members.map((m) => ({
                                id: m.personId,
                                label: `${m.memberId} · ${m.fullName}`,
                              }))
                            : customerOptions.filter((o) => !activeMemberPersonIds.has(o.id))
                        }
                      />
                    </Field>
                  )}
                </FormSection>
              </div>

              <PastHolds rows={dialog.plot.pastHolds} />
            </>
          }
          onSubmit={() =>
            run(() =>
              createHoldAction(
                dialog.plot.id,
                // As the Booking form sends them: "NEW" goes blank for the
                // service's match-or-create, and a lone buyer sends no share.
                holdParties.map((p) => {
                  const sharePercent = holdParties.length > 1 ? p.sharePercent : "";
                  return p.personId === "NEW"
                    ? { ...p, personId: "", sharePercent }
                    : { personId: p.personId, role: p.role, sharePercent };
                }),
                newKey(),
                {
                  type: holdSourceType,
                  personId:
                    holdSourceType === "THREE_PERCENT_CLUB" ? null : holdSourcePerson,
                }
              )
            )
          }
        />
      )}

      {dialog?.kind === "BOOK" && (
        <BookingFormDialog
          title="Start Booking"
          role={role}
          initialPlotId={dialog.plot.id}
          initialPersonId={forPerson?.personId}
          // Every row has its own Book button, so clicking one has already
          // chosen the Plot. Changing it inside the form would only ever be a
          // way to book something other than the row that was clicked.
          fixedPlot={{
            project: dialog.plot.project,
            plot: `${dialog.plot.plotNumber} · ${PLOT_TYPE_LABEL[dialog.plot.plotType] ?? dialog.plot.plotType}`,
          }}
          bookable={bookable}
          people={people}
          members={members}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(form) => run(() => submitBookingRequestAction(form, newKey()))}
        />
      )}

      {dialog?.kind === "REVIEW" && (
        <ReviewDialog
          row={dialog.row}
          detail={bookingDetail}
          selfRef={staffRef}
          selfIsMd={role === "MD"}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(input) =>
            run(() =>
              decideBookingRequestAction({ ...input, bookingId: dialog.row.id }, newKey())
            )
          }
        />
      )}

      {dialog?.kind === "DELIVER" && (
        <DeliverDialog
          row={dialog.row}
          detail={bookingDetail}
          people={people}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={({ buyers, completion }) =>
            run(async () => {
              // Two commands, in order, because they are two rules: the buyers
              // are recorded first and the route refuses to run without them.
              // Stopping on the first failure means a rejected route never
              // leaves half a delivery behind.
              const saved = await recordFinalBuyersAction(dialog.row.id, buyers, newKey());
              if (!saved.ok) return saved;
              return recordCompletionAction(dialog.row.id, completion, newKey());
            })
          }
        />
      )}

      {dialog?.kind === "AVAILABLE" && (
        <ConfirmDialog
          title={dialog.thenHold ? "Make Available & Hold" : "Make Available"}
          plot={dialog.plot}
          consequence={
            dialog.thenHold ? "Once the Plot is Available, the Hold form opens on it." : undefined
          }
          busy={busy}
          onClose={() => setDialog(null)}
          fields={
            <Field label="Reason — compulsory">
              <RemarkSelect className={inputClass} presets="makeAvailable" name="reason" required />
            </Field>
          }
          onSubmit={async (f) => {
            const { plot, thenHold } = dialog;
            const ok = await run(() => makeAvailableAction(plot.id, String(f.get("reason")), newKey()));
            // The second half of Make Available & Hold, on the Plot now Available.
            if (ok && thenHold) {
              startHoldParties();
              setHoldSourceType("THREE_PERCENT_CLUB");
              setHoldSourcePerson("");
              setDialog({ kind: "HOLD", plot: { ...plot, status: "AVAILABLE" } });
            }
          }}
        />
      )}

      {dialog?.kind === "CANCEL_HOLD" && dialog.plot.hold && (
        <ConfirmDialog
          title="Cancel Hold"
          ends
          plot={dialog.plot}
          busy={busy}
          onClose={() => setDialog(null)}
          fields={
            <Field label="Reason — compulsory">
              <RemarkSelect className={inputClass} presets="cancelHold" name="reason" required />
            </Field>
          }
          onSubmit={(f) =>
            run(() => cancelHoldAction(dialog.plot.hold!.id, String(f.get("reason")), newKey()))
          }
        />
      )}

      {dialog?.kind === "EXTEND" && dialog.plot.hold && (
        <ConfirmDialog
          title="Request Hold extension"
          plot={dialog.plot}
          busy={busy}
          onClose={() => setDialog(null)}
          fields={
            <>
              <Field label={`Additional days (1–${MAX_EXTENSION_DAYS})`}>
                <input
                  name="days"
                  type="number"
                  min={1}
                  max={MAX_EXTENSION_DAYS}
                  step={1}
                  defaultValue={1}
                  required
                  className={inputClass}
                  onWheel={(e) => e.currentTarget.blur()}
                />
              </Field>
              <Field label="Reason — compulsory">
                <RemarkSelect className={inputClass} presets="holdExtension" name="reason" required />
              </Field>
              <HoldHistory plot={dialog.plot} />
            </>
          }
          onSubmit={(f) =>
            run(() =>
              requestExtensionAction(
                dialog.plot.hold!.id,
                String(f.get("reason")),
                Number(f.get("days")) * 24,
                newKey()
              )
            )
          }
        />
      )}

      {dialog?.kind === "DECIDE_EXTENSION" && dialog.plot.hold?.pendingExtensionId && (
        <ConfirmDialog
          title={dialog.approve ? "Approve Hold extension" : "Reject Hold extension"}
          ends={!dialog.approve}
          plot={dialog.plot}
          consequence={`${
            dialog.approve
              ? "The new expiry applies from the original expiry, not from now."
              : "The Hold keeps its existing expiry."
          } Reviewing never pauses the timer — current expiry ${formatIstDateTime(
            dialog.plot.hold.expiresAt
          )}.${
            dialog.plot.hold.pendingExtensionReason
              ? ` Requested because: ${dialog.plot.hold.pendingExtensionReason}`
              : ""
          }`}
          busy={busy}
          onClose={() => setDialog(null)}
          fields={
            <Field label="Remark">
              <RemarkSelect
                className={inputClass}
                presets="decideHoldExtension"
                name="note"
                kind={dialog.approve ? "Approved" : "Rejected"}
              />
            </Field>
          }
          onSubmit={(f) =>
            run(() =>
              decideHoldExtensionAction(
                dialog.plot.hold!.pendingExtensionId!,
                dialog.approve,
                String(f.get("note") ?? ""),
                newKey()
              )
            )
          }
        />
      )}

      {dialog?.kind === "DECIDE_REQUEST" && (
        <Modal
          title={dialog.approve ? "Approve Member Hold Request" : "Reject Member Hold Request"}
          onClose={() => setDialog(null)}
        >
          <div className="rounded-xl border border-border/60 bg-secondary p-3 text-xs">
            <p className="font-semibold text-foreground">
              {dialog.request.project} · {dialog.request.plot} · for {dialog.request.buyer}
            </p>
            <p className="mt-1 text-muted-foreground">
              {dialog.approve
                ? "Approval creates a 72-hour Hold for the named buyer and freezes the Plot's PLC snapshot."
                : "The remark is shown to the Member. The Plot stays as it is."}
            </p>
          </div>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const note = String(new FormData(e.currentTarget).get("note"));
              run(() => decideHoldRequestAction(dialog.request.id, dialog.approve, note, newKey()));
            }}
          >
            <Field label="Remark — compulsory">
              <RemarkSelect
                className={inputClass}
                presets="decideHoldRequest"
                name="note"
                required
                kind={dialog.approve ? "Approved" : "Rejected"}
              />
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setDialog(null)}>
                Back
              </Button>
              <Button type="submit" size="sm" variant={dialog.approve ? "default" : "destructive"} disabled={busy}>
                {busy ? "Processing…" : dialog.approve ? "Confirm approval" : "Confirm rejection"}
              </Button>
            </div>
          </form>
        </Modal>
      )}

    </AppShell>
    </ModalError.Provider>
  );
}

/* ---------------------------------------------------------------- dialogs */



/** DESIGN §5.1 — record identifier, exact action, consequences, compulsory reason. */
function ConfirmDialog({
  title,
  plot,
  consequence,
  ends,
  fields,
  width,
  busy,
  onClose,
  onSubmit,
}: {
  title: string;
  plot: PlotRowView;
  consequence?: string;
  /** It stops or refuses something, so Confirm is red — as the menu item that opened it. */
  ends?: boolean;
  fields: React.ReactNode;
  width?: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (form: FormData) => void;
}) {
  return (
    <Modal title={title} onClose={onClose} width={width}>
      <div className="rounded-xl border border-border/60 bg-secondary p-3 text-xs">
        <p className="font-semibold text-foreground">
          {plot.plotNumber} · {PLOT_TYPE_LABEL[plot.plotType] ?? plot.plotType} · {plot.project}
        </p>
        {consequence && <p className="mt-1 text-muted-foreground">{consequence}</p>}
      </div>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(new FormData(e.currentTarget));
        }}
      >
        {fields}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Back
          </Button>
          <Button type="submit" size="sm" variant={ends ? "destructive" : "default"} disabled={busy}>
            {busy ? "Processing…" : "Confirm"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

type GridRow = {
  plotNumber: string;
  plotType: string;
  widthFt: string;
  lengthFt: string;
  exactAreaSqFt: string;
  exactAreaReason: string;
  /** Set when the Plot is irregular: its sides, and/or an area typed directly. */
  irregular: boolean;
  /** Irregular sides as typed (owner, 2 Dec 2026). */
  sides: SideTexts;
  /** The four sides. The Charge is read out of these, never typed (PLC spec §4.1). */
  boundaries: BoundaryRow[];
};

const EMPTY_ROW: GridRow = {
  plotNumber: "",
  plotType: "RESIDENTIAL",
  widthFt: "",
  lengthFt: "",
  exactAreaSqFt: "",
  exactAreaReason: "",
  irregular: false,
  sides: NO_SIDES,
  boundaries: [],
};

/**
 * PRD §8.4 Edit Plot Details, under §8.7: a compulsory reason, and old/new kept
 * in History by the command. Dimensions and the four sides are the whole form —
 * there is no Location Charge field to correct, because correcting a side is
 * what corrects the Charge.
 */
/** Only the fields the correction touches — the list row carries far more. */
export type EditablePlot = {
  id: string;
  plotNumber: string;
  /** Correctable (owner, 2 Dec 2026). */
  plotType: string;
  status: string;
  widthFt: string;
  lengthFt: string;
  exactAreaSqFt: string;
  exactAreaReason: string;
  /** Irregular sides as saved, "" when not set (owner, 2 Dec 2026). */
  sides: SideTexts;
  boundaries: BoundaryRow[];
};

export function EditPlotDetailsDialog({
  plot,
  components,
  busy,
  onClose,
  onSubmit,
}: {
  plot: EditablePlot;
  components: Array<{ category: string; threshold: string | null; percent: string }>;
  busy: boolean;
  onClose: () => void;
  onSubmit: (
    details: {
      plotNumber?: string;
      plotType?: "RESIDENTIAL";
      widthFt?: string;
      lengthFt?: string;
      exactAreaSqFt?: string;
      exactAreaReason?: string;
      sides?: PlotSideLengths;
      boundaries: Array<{
        side: "NORTH";
        kind: "ROAD";
        roadWidthFt?: string;
        reference?: string;
      }>;
    },
    reason: string
  ) => void;
}) {
  const [form, setForm] = React.useState({
    plotNumber: plot.plotNumber,
    widthFt: dimensionText(plot.widthFt),
    lengthFt: dimensionText(plot.lengthFt),
    exactAreaSqFt: plot.exactAreaSqFt,
    exactAreaReason: plot.exactAreaReason,
    plotType: plot.plotType,
    sides: { ...plot.sides, ...Object.fromEntries(SIDE_BOXES.map(([key]) => [key, dimensionText(plot.sides[key])])) } as SideTexts,
  });
  // Width and Length follow from the sides while any is typed (owner, 2 Dec 2026).
  // Owner, 2 Dec 2026: one small choice for how the size is given — W × L, Sides or Area — and
  // only that choice's boxes show. It opens on what this Plot already has.
  const [sizeMode, setSizeMode] = React.useState<"SIZE" | "SIDES" | "AREA">(
    anySide(plot.sides) ? "SIDES" : plot.exactAreaSqFt ? "AREA" : "SIZE"
  );
  const sided = sizeMode === "SIDES";
  const [boundaries, setBoundaries] = React.useState<BoundaryRow[]>(() =>
    SIDES.map((side) => {
      const b = plot.boundaries.find((x) => x.side === side);
      return b
        ? { ...b, roadWidthFt: dimensionText(b.roadWidthFt ?? "") }
        : { side, kind: "PLOT", roadWidthFt: "", reference: "" };
    })
  );
  const [reason, setReason] = React.useState("");

  const preview = derivePreview(
    { ...form, sides: sided ? form.sides : NO_SIDES, exactAreaSqFt: sizeMode === "AREA" ? form.exactAreaSqFt : "" },
    boundaries,
    components
  );
  return (
    <Modal title={`Edit Plot Details — ${plot.plotNumber}`} onClose={onClose}>
      {/* Modal spaces its children by 16px. Every block here was a child, so
          seven gaps cost more height than any single control on the form. One
          wrapper makes them one child, spaced by this. */}
      <div className="space-y-2.5">
      {/* No booked-Plot warning (owner, 2 Dec 2026): the MD's correction simply carries into the frozen Location Charge. */}

      {/* Plot No. and Type side by side, Width and Length under them (Type correctable, owner 2 Dec 2026). */}
      <div className="grid grid-cols-2 gap-2">
        <Field label="Plot No.">
          <Input
            className={inputClass}
            value={form.plotNumber}
            onChange={(e) => setForm({ ...form, plotNumber: e.target.value.toUpperCase() })}
          />
        </Field>
        <Field label="Type">
          <select
            aria-label="Plot Type"
            className={inputClass}
            value={form.plotType}
            onChange={(e) => setForm({ ...form, plotType: e.target.value })}
          >
            {Object.entries(PLOT_TYPE_LABEL).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </Field>
      </div>

      {/* How the size is given (names: owner, 3 Dec 2026). */}
      <div role="group" aria-label="How the size is given" className="grid grid-cols-3 rounded-xl border border-border bg-secondary p-1 text-xs">
        {([["SIZE", "Width x Length"], ["SIDES", "Irregular Sides"], ["AREA", "Area In SQFT"]] as const).map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            aria-pressed={sizeMode === mode}
            onClick={() => setSizeMode(mode)}
            className={`h-7 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-9 ${
              sizeMode === mode ? "bg-card font-semibold shadow-sm" : "font-medium hover:bg-card/60"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {/* Clicking a choice moves nothing (owner, 3 Dec 2026): all three sets of boxes share one
          cell, so it is always the tallest one's height; only the chosen set is visible. */}
      <div className="grid [&>*]:[grid-area:1/1]">
        <div className={`grid grid-cols-2 gap-2 ${sizeMode === "SIZE" ? "" : "invisible"}`}>
          <Field label="Width ft (Primary Road)">
            <Input
              className={inputClass}
              value={form.widthFt}
              placeholder="40'6&quot;"
              onChange={sizeChange(form.widthFt, (v) => setForm({ ...form, widthFt: v }))}
            />
          </Field>
          <Field label="Length ft">
            <Input
              className={inputClass}
              value={form.lengthFt}
              placeholder="50'"
              onChange={sizeChange(form.lengthFt, (v) => setForm({ ...form, lengthFt: v }))}
            />
          </Field>
        </div>
        {/* North, East, South, West (full sides) and Other (the cut corner's slant). */}
        <div className={sided ? "" : "invisible"}>
          <SideBoxes
            sides={form.sides}
            onChange={(sides) => setForm({ ...form, sides })}
            className="h-9 w-full min-w-0 max-md:h-10 rounded-lg border border-input bg-card px-1 text-center text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
        <div className={`grid grid-cols-2 gap-2 ${sizeMode === "AREA" ? "" : "invisible"}`}>
          <Field label="Area sq ft">
            <Input
              className={inputClass}
              inputMode="decimal"
              value={form.exactAreaSqFt}
              onChange={(e) => setForm({ ...form, exactAreaSqFt: e.target.value })}
            />
          </Field>
          <Field label="Reason for the area">
            <RemarkSelect
              presets="plotAreaReason"
              className={inputClass}
              value={form.exactAreaReason}
              onChange={(v) => setForm({ ...form, exactAreaReason: v })}
            />
          </Field>
        </div>
      </div>

      <p className="pt-1 text-sm font-semibold">Boundaries</p>
      {/* Two across at this width: four sides down one column spent four rows
          on four short controls, and the dialog has more width than height. */}
      <div className="grid gap-x-3 gap-y-1.5 sm:grid-cols-2">
        {boundaries.map((boundary, i) => (
          <SideControl
            key={boundary.side}
            boundary={boundary}
            plcComponents={components}
            onChange={(patch) =>
              setBoundaries((prev) => prev.map((x, j) => (j === i ? { ...x, ...patch } : x)))
            }
          />
        ))}
      </div>

      {/* Derived, not entered — so it reads as a result beside the button that
          commits it, rather than as another panel to scroll past. */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl border border-border/60 bg-secondary px-3 py-1.5">
        <AreaReadout preview={preview} />
        <p className="text-xs text-muted-foreground">
          Location Charge{" "}
          <span className="text-sm font-semibold tabular-nums text-foreground">{preview.plc}</span>
        </p>
        {preview.issue && <p className="w-full text-[11px] text-amber-800">{preview.issue}</p>}
      </div>

      <Field label="Reason — compulsory, kept in History">
        <RemarkSelect presets="editPlot" className={inputClass} value={reason} onChange={setReason} required />
      </Field>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          Back
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={busy || reason.trim().length < 3 || !form.plotNumber.trim()}
          onClick={() =>
            onSubmit(
              {
                plotNumber: form.plotNumber.trim(),
                plotType: form.plotType as "RESIDENTIAL",
                widthFt: sided ? undefined : parseDimension(form.widthFt) || undefined,
                lengthFt: sided ? undefined : parseDimension(form.lengthFt) || undefined,
                sides: sided ? parsedSides(form.sides) : undefined,
                // Only the chosen way is sent: an Area typed earlier is dropped when Sides or W × L is chosen.
                exactAreaSqFt: sizeMode === "AREA" ? form.exactAreaSqFt || undefined : undefined,
                exactAreaReason: sizeMode === "AREA" ? form.exactAreaReason || undefined : undefined,
                boundaries: boundaries.map((b) => ({
                  side: b.side as "NORTH",
                  kind: b.kind as "ROAD",
                  roadWidthFt: parseDimension(b.roadWidthFt ?? "") || undefined,
                  reference: b.reference || undefined,
                })),
              },
              reason
            )
          }
        >
          {busy ? "Saving…" : "Save correction"}
        </Button>
      </div>
      </div>
    </Modal>
  );
}

/** PRD §16.4 — controlled Excel-style grid inside the CRM; no CSV upload. */
/**
 * Preparing inventory is a data-entry session, not a question. Twenty rows of
 * plot number, dimensions and four boundaries each do not belong in a dialog
 * floating over the list they are about — so this renders the form and the page
 * around it supplies the chrome.
 */
/**
 * The Prepare Inventory tracks, named once so the sticky header and every row
 * cannot drift apart — a heading over the wrong field is worse than no heading.
 */
const PREPARE_GRID = "lg:grid-cols-[3.5rem_5rem_9rem_1fr_10.5rem_5rem_7rem_2rem]";

export function PrepareInventoryForm({
  projects,
  busy,
  onCancel,
  onSubmit,
}: {
  projects: ProjectView[];
  busy: boolean;
  onCancel: () => void;
  onSubmit: (projectId: string, rows: Parameters<typeof prepareInventoryAction>[1]) => void;
}) {
  const [projectId, setProjectId] = React.useState(projects[0]?.id ?? "");
  const [rows, setRows] = React.useState<GridRow[]>([]);
  const [bulkCount, setBulkCount] = React.useState("1");

  const project = projects.find((p) => p.id === projectId);

  const update = (index: number, patch: Partial<GridRow>) =>
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  /** Generate N sequential rows starting from bulkStart (numeric increment). */
  function handleBulkAdd() {
    const count = Math.max(1, Math.min(500, parseInt(bulkCount, 10) || 1));
    setRows((prev) => {
      const newRows: GridRow[] = Array.from({ length: count }, () => ({
        ...EMPTY_ROW,
        boundaries: emptyBoundaries(),
        plotNumber: "",
      }));
      return [...prev, ...newRows];
    });
  }

  const bands = project
    ? plcDisplayComponents(
        project.plcComponents.map((c) => ({
          category: c.category as PlcComponentRule["category"],
          threshold: c.threshold,
          percent: c.percent,
        }))
      )
    : [];

  const named = rows.filter((r) => r.plotNumber.trim()).length;

  return (
    <div className="space-y-4">

      {/* ── Project selector + PLC bands ── */}
      <div className="space-y-3 pb-3 border-b border-border">
        <div className="flex items-center gap-3">
          <label htmlFor="prepare-project" className="shrink-0 text-xs font-medium text-muted-foreground">
            Project
          </label>
          <select
            id="prepare-project"
            className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-card px-3 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring transition-colors max-md:h-10"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {projectFullLabel(p)}
              </option>
            ))}
          </select>
        </div>

        {/* PLC rate strip — nothing at all when the Project has no published
            version (owner, 18 Nov 2026: no warning line). */}
        {bands.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-lg border border-border bg-muted px-3 py-2">
            {bands.map((band, i) => (
              <span key={i} className="text-[11px] text-muted-foreground">
                {band.label}{" "}
                <span className="font-semibold tabular-nums text-foreground">
                  {formatPercent(band.percent)}
                </span>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* ── Column header ──
          Sticky, because at row fifteen the question is which column this is. */}
      {rows.length > 0 && (
      <div
        className={`sticky top-0 z-10 hidden border-b border-border bg-muted/95 px-3 pb-1.5 pt-2 backdrop-blur-sm lg:grid ${PREPARE_GRID} lg:gap-3`}
      >
        {/* One label per control, in the same track, so a heading sits directly
            above the thing it names. Area, PLC and Irregular used to share the
            last track under one heading and carried their own inline labels
            instead — three names floating in a wide gap. */}
        {["Sr No", "Plot No.", "Type", "Dimensions (W × L ft)", "Area", "PLC", "Irregular"].map(
          (h) => (
            <span key={h} className="whitespace-nowrap text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {h}
            </span>
          )
        )}
      </div>
      )}

      {/* ── Plot rows ──
          No inner scroll box. Capping these at 58vh was right inside a dialog
          and wrong on a page: it left the rows in a letterbox while the page
          behind it did not move, so twenty rows meant scrolling a window
          instead of reading a list. */}
      <div className="space-y-2">
        {rows.map((row, i) => {
          const preview = derivePreview(row, row.boundaries, project?.plcComponents ?? []);
          return (
          <div
              key={i}
              // Alternating ground: twenty identical cards are twenty places to
              // lose your line. The serial alone was not enough to hold it.
              // A stronger line than the hairline used elsewhere. This is a
              // data-entry grid, not chrome: the row edge has to be findable at
              // a glance when twenty of them are stacked.
              className={`overflow-hidden rounded-xl border-2 border-muted-foreground/20 transition-colors hover:border-primary/50 ${
                i % 2 === 0 ? "bg-card" : "bg-secondary/60"
              }`}
            >
              {/* ── Top line: plot details ── */}
              {/* Below lg it is three lines: Plot No. and Type (and remove), the size, then Area, PLC and Irregular. */}
              <div className={`grid grid-cols-[1fr_1fr_2rem] ${PREPARE_GRID} gap-3 items-center px-3 py-2 border-b border-border max-lg:gap-2`}>
                {/* Row serial */}
                <span className="hidden lg:flex items-center justify-center text-[11px] font-bold tabular-nums text-muted-foreground select-none bg-secondary rounded h-6 w-6 border border-border">
                  {i + 1}
                </span>

                {/* Plot No. */}
                <input
                  className="h-8 w-full rounded-lg border border-border bg-muted px-2 text-xs font-bold text-foreground max-md:h-10 focus:outline-none focus:ring-1 focus:ring-ring focus:bg-card transition-colors"
                  placeholder="Plot no."
                  value={row.plotNumber}
                  onChange={(e) => update(i, { plotNumber: e.target.value.toUpperCase() })}
                />

                {/* Type */}
                <select
                  className="h-8 w-full rounded-lg border border-border bg-muted px-2 text-xs font-medium text-foreground max-md:h-10 focus:outline-none focus:ring-1 focus:ring-ring focus:bg-card transition-colors"
                  value={row.plotType}
                  onChange={(e) => update(i, { plotType: e.target.value })}
                >
                  {Object.entries(PLOT_TYPE_LABEL).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>

                {/* Dimensions — Width × Length, or for an Irregular Plot its five
                    sides N, E, S, W, Other, Other 2 (owner, 2 and 8 Dec 2026); the area follows
                    from them and can still be typed in the Area column. */}
                <div className="min-w-0 max-lg:order-1 max-lg:col-span-3">
                {row.irregular ? (
                  <SideBoxes
                    inline
                    sides={row.sides}
                    onChange={(sides) => update(i, { sides })}
                    className="h-8 w-full min-w-0 max-md:h-10 rounded-lg border border-border bg-muted px-1 text-center text-[11px] text-foreground focus:outline-none focus:ring-1 focus:ring-ring focus:bg-card transition-colors"
                  />
                ) : (
                <div className="flex items-center gap-2">
                  <input
                    className="h-8 w-full rounded-lg border border-border bg-muted px-2 text-xs text-foreground max-md:h-10 focus:outline-none focus:ring-1 focus:ring-ring focus:bg-card transition-colors"
                    placeholder="Width (Primary Road)"
                    value={row.widthFt}
                    onChange={sizeChange(row.widthFt, (v) => update(i, { widthFt: v }))}
                  />
                  <span className="text-muted-foreground font-bold select-none">×</span>
                  <input
                    className="h-8 w-full rounded-lg border border-border bg-muted px-2 text-xs text-foreground max-md:h-10 focus:outline-none focus:ring-1 focus:ring-ring focus:bg-card transition-colors"
                    placeholder="Length"
                    value={row.lengthFt}
                    onChange={sizeChange(row.lengthFt, (v) => update(i, { lengthFt: v }))}
                  />
                </div>
                )}
                </div>

                {/* Area — plain figures, no box: these are read, not pressed.
                    The number carries the weight, the unit stays quiet beside
                    it, and an unfilled row says nothing rather than 0.00.
                    Irregular turns sq ft into a box: what is typed there is the
                    Plot's area, over Width × Length (owner, 18 Nov 2026). */}
                <div className="flex items-baseline gap-2 tabular-nums max-lg:order-1 max-lg:col-span-3">
                  {[
                    { value: preview.areaSqFt, unit: "sq ft", title: "Area in Square Feet" },
                    { value: preview.areaSqYd, unit: "sq yd", title: "Area in Square Yards" },
                  ].map((area) => (
                    <span
                      key={area.unit}
                      title={area.title}
                      // The figure right-aligned against a unit of fixed width,
                      // so twenty rows of different digit counts still line up
                      // in two columns instead of drifting.
                      className="flex flex-1 items-baseline justify-end gap-1"
                    >
                      {row.irregular && area.unit === "sq ft" ? (
                        <input
                          className="h-7 w-full min-w-0 max-md:h-9 rounded-md border border-border bg-muted px-1.5 text-right text-xs font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-ring focus:bg-card transition-colors"
                          inputMode="decimal"
                          aria-label="Area in square feet"
                          placeholder={area.value === "—" ? "sq ft" : area.value}
                          value={row.exactAreaSqFt}
                          onChange={(e) => update(i, { exactAreaSqFt: e.target.value })}
                        />
                      ) : (
                        <span
                          className={`text-xs font-semibold ${
                            area.value === "—" ? "text-muted-foreground/60" : "text-foreground"
                          }`}
                        >
                          {area.value}
                        </span>
                      )}
                      <span className="w-8 shrink-0 text-[10px] text-muted-foreground">{area.unit}</span>
                    </span>
                  ))}
                </div>

                {/* PLC */}
                <span className="tabular-nums text-xs font-bold text-foreground bg-secondary border border-border px-2 py-0.5 rounded text-center max-lg:order-1 max-lg:py-1.5">
                  <span className="font-medium lg:hidden">PLC </span>
                  {preview.plc}
                </span>

                {/* Irregular */}
                <label
                  title="Irregular plot — enter its sides (N, E, S, W, Other, Other 2); the area follows, or type its sq ft"
                  className="flex cursor-pointer select-none items-center gap-1.5 rounded-lg border border-border bg-card px-2 py-1 text-[11px] font-medium text-muted-foreground max-lg:order-1 max-lg:col-span-2 max-lg:py-1.5 transition-colors hover:text-foreground has-[:checked]:border-primary/50 has-[:checked]:text-foreground"
                >
                  <input
                    type="checkbox"
                    className="h-3.5 w-3.5 rounded border-border accent-primary"
                    checked={row.irregular}
                    onChange={(e) =>
                      update(i, {
                        irregular: e.target.checked,
                        // Width and Length stay; unticking drops the typed area and the sides.
                        ...(e.target.checked ? {} : { exactAreaSqFt: "", exactAreaReason: "", sides: NO_SIDES }),
                      })
                    }
                  />
                  Irregular
                </label>

                {/* Remove — its own track, so nothing above it shifts when the
                    second row appears and it can be gone. */}
                {rows.length > 1 ? (
                  <button
                    type="button"
                    title="Remove this plot"
                    className="justify-self-center p-1 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                    onClick={() => setRows((prev) => prev.filter((_, j) => j !== i))}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <span aria-hidden />
                )}
              </div>

              {/* ── Bottom line: 4 boundaries with shaded background and dark vertical dividers ── */}
              <div className="grid grid-cols-2 lg:grid-cols-4 bg-muted/80 divide-x divide-y lg:divide-y-0 divide-border rounded-b-xl border-t border-border">
                {row.boundaries.map((boundary, b) => (
                  <SideControl
                    key={boundary.side}
                    layout="inline"
                    boundary={boundary}
                    plcComponents={project?.plcComponents}
                    onChange={(patch) =>
                      update(i, {
                        boundaries: row.boundaries.map((x, j) => (j === b ? { ...x, ...patch } : x)),
                      })
                    }
                  />
                ))}
              </div>

              {/* Validation issue */}
              {preview.issue && (
                <div className="px-3 py-1.5 border-t border-border rounded-b-xl bg-amber-50">
                  <span className="text-[11px] font-medium text-amber-700">{preview.issue}</span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* ── Footer actions ── */}
      <div className={`flex flex-col gap-3 ${rows.length > 0 ? "border-t border-border pt-3" : ""}`}>

        {/* Bulk-add bar */}
        <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <label htmlFor="prepare-count">Add plots</label>
          <input
            id="prepare-count"
            type="number"
            min={1}
            max={500}
            className={`h-8 w-16 rounded-lg border border-border bg-card px-2 text-xs text-foreground tabular-nums focus:outline-none focus:ring-1 focus:ring-ring transition-colors max-md:h-10 ${NO_STEPPER}`}
            onWheel={(e) => e.currentTarget.blur()}
            value={bulkCount}
            onChange={(e) => setBulkCount(e.target.value)}
            title="Number of plots to add"
          />
          <Button type="button" variant="outline" size="sm" onClick={handleBulkAdd}>
            <Plus className="mr-1 h-3.5 w-3.5" />
            Add {parseInt(bulkCount, 10) > 1 ? `${parseInt(bulkCount, 10)} plots` : "plot"}
          </Button>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">
            {rows.length > 0 ? `${rows.length} plot${rows.length === 1 ? "" : "s"} in grid` : "No plots yet — add some above"}
          </span>
          <div className="flex items-center gap-2">
            {/* The same pair every dialog in the app ends with: the way out on
                the left in outline, the commit on the right. The overrides that
                were here made Cancel a third kind of button. */}
            <Button type="button" variant="outline" size="sm" className="w-24" onClick={onCancel}>
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              className="min-w-[8rem]"
              disabled={busy || !projectId || named === 0}
              onClick={() =>
                onSubmit(
                  projectId,
                  rows
                    .filter((r) => r.plotNumber.trim())
                    .map((r) => ({
                      plotNumber: r.plotNumber,
                      plotType: r.plotType as "RESIDENTIAL",
                      // Irregular with sides: the sides are sent and Width/Length follow from them.
                      widthFt: r.irregular && anySide(r.sides) ? undefined : parseDimension(r.widthFt) || undefined,
                      lengthFt: r.irregular && anySide(r.sides) ? undefined : parseDimension(r.lengthFt) || undefined,
                      sides: r.irregular && anySide(r.sides) ? parsedSides(r.sides) : undefined,
                      exactAreaSqFt: r.irregular ? r.exactAreaSqFt || undefined : undefined,
                      // The grid has no reason box (owner, 18 Nov 2026): the tick is the reason.
                      exactAreaReason: r.irregular && r.exactAreaSqFt ? r.exactAreaReason || "IRREGULAR PLOT" : undefined,
                      boundaries: r.boundaries.map((b) => ({
                        side: b.side as "NORTH",
                        kind: b.kind as "ROAD",
                        roadWidthFt: parseDimension(b.roadWidthFt ?? "") || undefined,
                        reference: b.reference || undefined,
                      })),
                    }))
                )
              }
            >
              {busy ? "Saving…" : named > 0 ? `Save ${named} Plot${named === 1 ? "" : "s"}` : "Save"}
            </Button>
          </div>
        </div>

      </div>

      <p className="text-right text-[11px] text-muted-foreground">Prepared {formatIst(new Date())}.</p>
    </div>
  );
}
