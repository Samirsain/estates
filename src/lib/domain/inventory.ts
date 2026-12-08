// Project and Plot rules — prd-corrections.md §15, §16; design.md §7.
// Exact decimal arithmetic only (ARCHITECTURE §3.4): no binary floating point
// touches an area, a percentage or a share.

import { Prisma } from "@prisma/client";
import type { PlotCorner } from "./plot-sketch.ts";

const D = Prisma.Decimal;
export type Decimal = Prisma.Decimal;

export const SQ_FT_PER_SQ_YD = new D("9");
export const SQ_M_PER_SQ_FT = new D("0.09290304");

export type PlotRestriction = "NONE" | "NOT_YET_RELEASED" | "NOT_FOR_SALE" | "PLEDGE";
export type PlotStatus =
  | "NOT_AVAILABLE"
  | "AVAILABLE"
  | "HOLD"
  | "WAITING_FOR_BOOKING_APPROVAL"
  | "BOOKED"
  | "PAYMENT_COMPLETED"
  | "REFUND_PENDING"
  | "DELIVERED";

/* ------------------------------------------------------------------ area */

export type AreaInput =
  | { kind: "REGULAR"; widthFt: string | number; lengthFt: string | number }
  /** Irregular Plot — the exact area is entered and a reason is compulsory. */
  | { kind: "EXACT"; exactAreaSqFt: string | number; reason: string }
  /** Irregular Plot measured by its sides (owner, 2 Dec 2026). */
  | { kind: "SIDES"; sides: PlotSideLengths };

/** An Irregular Plot's sides in decimal feet, already parsed (owner, 2 Dec 2026); Other cuts one corner. */
export type PlotSideLengths = {
  northFt?: string;
  eastFt?: string;
  southFt?: string;
  westFt?: string;
  otherFt?: string;
  /** A sixth side (owner, 8 Dec 2026): with Other, the corner is a step — see sidesSize. */
  other2Ft?: string;
  otherCorner?: PlotCorner;
};

/** The corner Other cuts → the two sides that meet there (horizontal first). */
const CUT: Record<PlotCorner, readonly ["northFt" | "southFt", "eastFt" | "westFt"]> = {
  NE: ["northFt", "eastFt"],
  NW: ["northFt", "westFt"],
  SW: ["southFt", "westFt"],
  SE: ["southFt", "eastFt"],
};
export const CORNER_LABEL: Record<PlotCorner, string> = { NE: "N-E", NW: "N-W", SW: "S-W", SE: "S-E" };

const SIDE_NAME = { northFt: "North", eastFt: "East", southFt: "South", westFt: "West", otherFt: "Other", other2Ft: "Other 2" } as const;
const given = (value: string | undefined) => value !== undefined && value !== null && String(value).trim() !== "";

type Saved = { toString(): string } | null;
/** A Plot's saved sides as text ("" when not set), for the edit boxes and the drawing. */
export function sideTexts(p: {
  sideNorthFt: Saved;
  sideEastFt: Saved;
  sideSouthFt: Saved;
  sideWestFt: Saved;
  sideOtherFt: Saved;
  sideOther2Ft: Saved;
  sideOtherCorner: PlotCorner | null;
}) {
  const text = (value: Saved) => value?.toString() ?? "";
  return {
    northFt: text(p.sideNorthFt),
    eastFt: text(p.sideEastFt),
    southFt: text(p.sideSouthFt),
    westFt: text(p.sideWestFt),
    otherFt: text(p.sideOtherFt),
    other2Ft: text(p.sideOther2Ft),
    /** "" when not set; Other is drawn at this corner (owner, 2 Dec 2026). */
    otherCorner: (p.sideOtherCorner ?? "") as PlotCorner | "",
  };
}

/** The sides to draw (three or more of N/E/S/W), Other and Other 2, or null for a Plot drawn by Width × Length. */
export function drawnSides(texts: ReturnType<typeof sideTexts>) {
  const lengths = { NORTH: texts.northFt, EAST: texts.eastFt, SOUTH: texts.southFt, WEST: texts.westFt };
  return Object.values(lengths).filter(Boolean).length >= 3
    ? { lengths, other: texts.otherFt || undefined, other2: texts.other2Ft || undefined, corner: texts.otherCorner || undefined }
    : null;
}

export function hasSides(sides: PlotSideLengths | undefined): boolean {
  return !!sides && Object.values(sides).some((value) => given(value));
}

/**
 * Owner, 2 Dec 2026. Four sides: Width = (North + South) ÷ 2, Length = (East + West) ÷ 2,
 * area = Width × Length — "the same way as now". A fifth side (Other) is kept for the
 * drawing and never added. Three sides: the triangle formula (Heron). Anything else is refused.
 */
export function sidesSize(sides: PlotSideLengths): { widthFt: Decimal | null; lengthFt: Decimal | null; areaSqFt: Decimal } {
  const side = (key: keyof typeof SIDE_NAME) =>
    measure(sides[key], `The ${SIDE_NAME[key]} side must be a number of feet greater than zero.`);
  const main = (["northFt", "eastFt", "southFt", "westFt"] as const).filter((key) => given(sides[key]));
  if (given(sides.other2Ft)) {
    if (!given(sides.otherFt)) throw new Error("Other 2 is the sixth side: enter Other first.");
    if (main.length < 4) throw new Error("Other 2 is the sixth side: enter North, East, South and West first.");
    const corner = sides.otherCorner;
    if (!corner || !(corner in CUT)) throw new Error("Choose the corner the step is at: N-E, N-W, S-W or S-E.");
    // Owner, 8 Dec 2026 (Plot 132TO137): six sides make a stepped corner — a rectangle cut out of
    // it. Each box is that edge as it runs: Other runs East-West, Other 2 North-South. As for four
    // sides, Width = (North + South + Other) ÷ 2 and Length = (East + West + Other 2) ÷ 2, and the
    // step's own Other × Other 2 comes off the area.
    const widthFt = side("northFt").add(side("southFt")).add(side("otherFt")).div(2);
    const lengthFt = side("eastFt").add(side("westFt")).add(side("other2Ft")).div(2);
    if (side("otherFt").gte(widthFt) || side("other2Ft").gte(lengthFt)) {
      throw new Error("The step is bigger than the Plot: check Other and Other 2.");
    }
    return { widthFt, lengthFt, areaSqFt: widthFt.mul(lengthFt).sub(side("otherFt").mul(side("other2Ft"))) };
  }
  if (given(sides.otherFt)) {
    if (main.length < 4) throw new Error("Other is the fifth side: enter North, East, South and West first.");
    side("otherFt");
    const corner = sides.otherCorner;
    if (!corner || !(corner in CUT)) throw new Error("Choose the corner the Other side cuts: N-E, N-W, S-W or S-E.");
    // Owner, 2 Dec 2026 (entry B): North, East, South, West are the full sides, as for any Plot;
    // Other is the slant across the chosen corner, cut at 45°. Each side meeting there loses
    // Other ÷ √2, and the area loses that triangle: Other² ÷ 4.
    const [cutX, cutY] = CUT[corner];
    const leg = side("otherFt").div(new D(2).sqrt());
    for (const cut of [cutX, cutY]) {
      if (leg.gt(side(cut))) {
        throw new Error(`Other is too long for the ${CORNER_LABEL[corner]} corner: it would cut away the whole ${SIDE_NAME[cut]} side.`);
      }
    }
    const widthFt = side("northFt").add(side("southFt")).div(2);
    const lengthFt = side("eastFt").add(side("westFt")).div(2);
    return { widthFt, lengthFt, areaSqFt: widthFt.mul(lengthFt).sub(side("otherFt").pow(2).div(4)) };
  }
  if (main.length === 4) {
    const widthFt = side("northFt").add(side("southFt")).div(2);
    const lengthFt = side("eastFt").add(side("westFt")).div(2);
    return { widthFt, lengthFt, areaSqFt: widthFt.mul(lengthFt) };
  }
  if (main.length === 3) {
    const [a, b, c] = main.map(side);
    const s = a.add(b).add(c).div(2);
    const product = s.mul(s.sub(a)).mul(s.sub(b)).mul(s.sub(c));
    if (product.lte(0)) throw new Error("These three sides cannot make a triangle. Check the lengths.");
    return { widthFt: null, lengthFt: null, areaSqFt: product.sqrt() };
  }
  throw new Error("Enter at least three sides: North, East, South or West (Other is a fifth).");
}

export type Areas = { areaSqFt: Decimal; areaSqYd: Decimal; areaSqM: Decimal };

/**
 * Derived areas are rounded to 4 decimals so every screen shows the same number.
 * PRD §23.1 sets the precision: "Plot area: up to four decimal places".
 */
/** A finite number, or a readable refusal: "abc" threw a raw DecimalError, and "NaN" or "Infinity" became the area. */
function measure(value: string | number | null | undefined, message: string): Decimal {
  let d: Decimal;
  try {
    d = new D(value ?? NaN);
  } catch {
    throw new Error(message);
  }
  if (!d.isFinite() || d.lte(0)) throw new Error(message);
  return d;
}

export function calculateAreas(input: AreaInput): Areas {
  let areaSqFt: Decimal;
  if (input.kind === "REGULAR") {
    const width = measure(input.widthFt, "Width and Length must be numbers greater than zero.");
    const length = measure(input.lengthFt, "Width and Length must be numbers greater than zero.");
    areaSqFt = width.mul(length);
  } else if (input.kind === "SIDES") {
    areaSqFt = sidesSize(input.sides).areaSqFt;
  } else {
    if (!input.reason?.trim()) {
      throw new Error("An exact area override requires a compulsory reason.");
    }
    areaSqFt = measure(input.exactAreaSqFt, "Area must be a number greater than zero.");
  }

  const round = (d: Decimal) => new D(d.toFixed(4));
  return {
    areaSqFt: round(areaSqFt),
    areaSqYd: round(areaSqFt.div(SQ_FT_PER_SQ_YD)),
    areaSqM: round(areaSqFt.mul(SQ_M_PER_SQ_FT)),
  };
}

/* -------------------------------------------------------------- boundaries */

export type BoundarySide = "NORTH" | "SOUTH" | "EAST" | "WEST";
export type BoundaryKind =
  | "ROAD"
  | "PLOT"
  | "COMMERCIAL"
  | "INFORMAL_SECTOR"
  | "PARK"
  | "PLAYGROUND"
  | "PARKING"
  | "PATH"
  | "FACILITIES"
  | "PUBLIC_UTILITY"
  | "OTHER";
export type Boundary = {
  side: BoundarySide;
  kind: BoundaryKind;
  /** A Decimal, a string or a number — whatever the caller already holds. */
  roadWidthFt?: string | number | { toString(): string } | null;
};

/**
 * A side is open when it does not abut another Plot. A Plot is a Plot whatever
 * its type, so Commercial and Informal Sector close a side exactly as a
 * Residential one does; a road, park, playground, facility or public utility
 * leaves it open.
 *
 * Defined by what closes a side rather than by listing what opens one, so a new
 * boundary kind is open unless it is deliberately made to close.
 *
 * Other Land closes a side. It is land the way the Plot beside it is land — not
 * a road, not a park — so it can no more make a corner than a neighbour can.
 *
 * A Park or Playground is faced, not open (owner, 1 Dec 2026): it is charged
 * as Park / Playground facing, so it never also counts towards Two side open.
 * Parking, Path, Facilities and Public Utility still open their side.
 */
const CLOSED_KINDS: BoundaryKind[] = ["PLOT", "COMMERCIAL", "INFORMAL_SECTOR", "OTHER", "PARK", "PLAYGROUND"];

export function isOpenSide(kind: BoundaryKind): boolean {
  return !CLOSED_KINDS.includes(kind);
}

/* ------------------------------------------------- what a Plot still allows */

/**
 * A Plot a Booking has taken hold of.
 *
 * From the moment a Booking Request is submitted, the Plot's dimensions and
 * sides are frozen into that request's snapshot and into the PLC frozen beside
 * it. Correcting them on the Plot afterwards does not correct the Booking — it
 * only makes the two disagree, quietly, with the Booking being the one that was
 * approved. So they stop being editable here and a correction goes through the
 * Booking instead.
 */
const COMMITTED_STATUSES: PlotStatus[] = [
  "WAITING_FOR_BOOKING_APPROVAL",
  "BOOKED",
  "PAYMENT_COMPLETED",
  "REFUND_PENDING",
  "DELIVERED",
];

export function plotIsCommitted(status: PlotStatus): boolean {
  return COMMITTED_STATUSES.includes(status);
}

/**
 * Plot details are the Plot's own facts until a Booking freezes them — except for the MD
 * (owner, 2 Dec 2026), who corrects a booked Plot too; its frozen Location Charge follows.
 */
export function canEditPlotDetails(status: PlotStatus, actorRole?: string): boolean {
  return actorRole === "MD" || !plotIsCommitted(status);
}

/**
 * A restriction decides whether a Plot may be sold, so it applies to
 * unallocated inventory only — a Hold or a Booking has already answered that
 * question and has to be released first.
 */
export function canSetRestriction(status: PlotStatus): boolean {
  return status === "AVAILABLE" || status === "NOT_AVAILABLE";
}

/* ------------------------------------------- what the charge is for, named */

/**
 * A Plot's position, written the one way the business writes it.
 *
 * Four sides, each open or closed, is sixteen states; the fifteen with at least
 * one open side each have a name, and a green side doubles them to thirty. That
 * is the whole vocabulary — nothing else can come out of here, which is the
 * point: "Location Charge for" is read across a list, and a phrase assembled
 * from parts reads differently on every row.
 *
 * Returned as lines because a green-area Plot is written on two.
 */
const THREE_SIDE_OPEN: Record<BoundarySide, string> = {
  WEST: "N-E-S THREE SIDE OPEN",
  EAST: "N-W-S THREE SIDE OPEN",
  NORTH: "E-S-W THREE SIDE OPEN",
  SOUTH: "E-N-W THREE SIDE OPEN",
};

/**
 * A corner is two roads meeting: one North/South and one East/West. Roads on
 * opposite sides are a through Plot, and a park or any other open side beside a
 * road is facing that thing — neither is a corner.
 */
function roadsMeet(boundaries: readonly Boundary[]): boolean {
  const roads = new Set(boundaries.filter((b) => b.kind === "ROAD").map((b) => b.side));
  return (roads.has("NORTH") || roads.has("SOUTH")) && (roads.has("EAST") || roads.has("WEST"));
}

function openSidesLabel(open: ReadonlySet<BoundarySide>, corner: boolean): string {
  switch (open.size) {
    case 0:
      return "NO OPEN SIDE";
    case 1:
      return `${[...open][0]} FACING`;
    case 2: {
      // Two opposite sides are a through Plot; two adjacent roads are a corner,
      // named North or South first; two adjacent open sides that are not both
      // roads (a park beside the road) are simply two side open.
      if (open.has("NORTH") && open.has("SOUTH")) return "NORTH-SOUTH TWO SIDE OPEN";
      if (open.has("EAST") && open.has("WEST")) return "EAST-WEST TWO SIDE OPEN";
      const pair = `${open.has("NORTH") ? "NORTH" : "SOUTH"}-${open.has("EAST") ? "EAST" : "WEST"}`;
      return corner ? `${pair} CORNER` : `${pair} TWO SIDE OPEN`;
    }
    case 3: {
      const closed = (["NORTH", "EAST", "SOUTH", "WEST"] as const).find((s) => !open.has(s));
      return THREE_SIDE_OPEN[closed!];
    }
    default:
      return "N-E-S-W FOUR SIDE OPEN";
  }
}

/**
 * Park and Playground are two categories in the PLC catalogue, so they are two
 * lines here — a Plot facing a playground is not sold as park facing.
 */
export function locationChargeLabel(boundaries: readonly Boundary[]): string[] {
  const open = new Set(boundaries.filter((b) => isOpenSide(b.kind)).map((b) => b.side));
  const green: string[] = [];
  if (boundaries.some((b) => b.kind === "PARK")) green.push("PARK FACING");
  if (boundaries.some((b) => b.kind === "PLAYGROUND")) green.push("PLAYGROUND FACING");
  // A Plot that faces only a park says so, not "NO OPEN SIDE" above it.
  if (open.size === 0 && green.length) return green;
  return [openSidesLabel(open, roadsMeet(boundaries)), ...green];
}

/* ------------------------------------------------------------------- PLC */

/**
 * The PLC catalogue. These four categories are the entire vocabulary: a Project
 * sets the percentages, it does not invent categories, and no code is typed
 * anywhere. Deduplication keys off the category, which is the stable key PLC
 * spec §2.3 and §3.3 require — one that survives a label change.
 *
 * A banded category charges the highest band the Plot reaches, so "three side
 * open" and "two side open" can never both land on the same Plot.
 */
export type PlcCategory = "ROAD_WIDTH" | "OPEN_SIDES" | "PARK_FACING" | "PLAYGROUND_FACING";

export const PLC_CATEGORIES: Record<PlcCategory, { label: string; banded: boolean; unit: string | null }> = {
  ROAD_WIDTH: { label: "Road width", banded: true, unit: "ft" },
  OPEN_SIDES: { label: "Open sides", banded: true, unit: "sides" },
  PARK_FACING: { label: "Park facing", banded: false, unit: null },
  PLAYGROUND_FACING: { label: "Playground facing", banded: false, unit: null },
};

/** Display order, so a breakdown reads the same way on every screen. */
export const PLC_CATEGORY_ORDER: PlcCategory[] = [
  "ROAD_WIDTH",
  "OPEN_SIDES",
  "PARK_FACING",
  "PLAYGROUND_FACING",
];

/** One configured row of a PLC version: a category, its band, its percentage. */
export type PlcComponentRule = {
  category: PlcCategory;
  /** Feet for ROAD_WIDTH, a count of open sides for OPEN_SIDES, null otherwise. */
  threshold?: string | number | null;
  percent: string | number;
  remark?: string | null;
};

export type PlcSnapshotComponent = {
  category: PlcCategory;
  label: string;
  percent: string;
  /** Which sides qualified — the side evidence PLC spec §7.1 asks a snapshot to keep. */
  evidence: string;
};

export type PlcSnapshot = {
  components: PlcSnapshotComponent[];
  totalPercent: Decimal;
};

const SIDE_WORD: Record<number, string> = { 1: "One", 2: "Two", 3: "Three", 4: "Four" };

function hasBand(threshold: string | number | { toString(): string } | null | undefined): boolean {
  return threshold !== null && threshold !== undefined && `${threshold}`.trim() !== "";
}

/**
 * A band under the cursor is empty, then "-", then "4", before it is ever 40.
 * Anything that is not yet a number reads as null here rather than throwing, so
 * a half-typed row can be described. Validation is a separate job and stays
 * strict — this never decides whether a configuration may be saved.
 */
function bandValue(
  threshold: string | number | { toString(): string } | null | undefined
): Decimal | null {
  if (!hasBand(threshold)) return null;
  try {
    return new D(String(threshold));
  } catch {
    return null;
  }
}

/**
 * The label a configured row displays. It is generated, never typed, so two
 * Projects can never describe the same band in two different ways.
 */
export function plcComponentLabel(
  category: PlcCategory,
  threshold?: string | number | null
): string {
  const meta = PLC_CATEGORIES[category];
  if (!meta) return String(category);
  if (!meta.banded) return meta.label;

  const from = bandValue(threshold);
  if (from === null) return `${meta.label} — band not set`;

  if (category === "OPEN_SIDES") {
    const val = from.toNumber();
    if (val === 2) return "Two side open";
    if (val === 2.5) return "Corner Plot";
    if (val === 3) return "Three side open";
    if (val === 4) return "Four side open";
    return `${SIDE_WORD[val] ?? from.toString()} side open`;
  }
  return `Road ${from.toString()} ft`;
}

/**
 * Labels for a whole configured version, in the order given.
 */
export function plcComponentLabels(rules: readonly PlcComponentRule[]): string[] {
  return rules.map((rule) => {
    const label = plcComponentLabel(rule.category, rule.threshold);
    return rule.remark ? `${label} (${rule.remark})` : label;
  });
}

/**
 * PLC spec §2 — Park facing and Playground facing are one green-area charge.
 * The charge is emitted under this category whichever of the two a version
 * happens to name, because PLC_CATEGORY_ORDER decides what reaches a snapshot
 * and a category missing from it is dropped without a word.
 */
export const GREEN_AREA_CATEGORY = "PARK_FACING" as const;

/**
 * The one green-area charge, named for what it is actually charging.
 *
 * The charge stays single — a Plot facing both a park and a playground pays it
 * once, and the two configured rows carry the same percentage. What the two
 * rows buy is the ability to tell those Plots apart afterwards: "Park facing"
 * and "Playground facing" and "Park and Playground facing" are three different
 * facts about a Plot, and the old label said the same thing for all three.
 *
 * The label is frozen into a Hold or Booking snapshot, so this reads correctly
 * on every snapshot taken from now on and rewrites none that already exist.
 */
export function greenAreaLabel(hasPark: boolean, hasPlayground: boolean): string {
  if (hasPark && hasPlayground) return "Park and Playground facing";
  if (hasPlayground) return "Playground facing";
  return "Park facing";
}

export function isGreenArea(category: PlcCategory): boolean {
  return category === "PARK_FACING" || category === "PLAYGROUND_FACING";
}

/**
 * The dearer of the configured green-area rules. Charged once means the higher
 * percentage, not whichever row the version listed first: the order a Project
 * happened to enter them in must not decide the price.
 */
export function greenAreaRule(
  rules: readonly PlcComponentRule[]
): PlcComponentRule | null {
  const green = rules.filter((r) => isGreenArea(r.category));
  if (green.length === 0) return null;
  return green.reduce((dearest, r) =>
    new D(r.percent).gt(new D(dearest.percent)) ? r : dearest
  );
}

/**
 * A configured version as it should be read: one row per charge. The two
 * green-area rows collapse into the single one the derivation actually makes,
 * so a reader can never add 2% and 1.5% and arrive at a price nobody pays.
 */
export function plcDisplayComponents(
  rules: readonly PlcComponentRule[]
): { label: string; percent: string }[] {
  const labels = plcComponentLabels(rules);
  const green = greenAreaRule(rules);
  const out: { label: string; percent: string }[] = [];
  let greenDone = false;
  rules.forEach((rule, i) => {
    if (isGreenArea(rule.category)) {
      if (greenDone || !green) return;
      greenDone = true;
      out.push({
        // Named for what the version configures, the way the snapshot is named
        // for what the Plot faces.
        label: greenAreaLabel(
          rules.some((r) => r.category === "PARK_FACING"),
          rules.some((r) => r.category === "PLAYGROUND_FACING")
        ),
        percent: String(green.percent),
      });
      return;
    }
    out.push({ label: labels[i], percent: String(rule.percent) });
  });
  return out;
}

/**
 * PLC spec §5.2 — a version whose bands contradict each other must not publish.
 * This throws rather than choosing one, because §5.3 forbids a silent fallback.
 */
export function validatePlcComponents(rules: readonly PlcComponentRule[]): void {
  const seen = new Set<string>();
  for (const rule of rules) {
    const meta = PLC_CATEGORIES[rule.category];
    if (!meta) throw new Error(`"${rule.category}" is not a PLC category.`);

    const banded = hasBand(rule.threshold);
    if (meta.banded && !banded) throw new Error(`${meta.label} needs a band value.`);
    if (!meta.banded && banded) throw new Error(`${meta.label} does not take a band value.`);

    // Say which row and what is wrong with it. Letting Decimal throw its own
    // "[DecimalError] Invalid argument" would be accurate and useless.
    const percent = bandValue(rule.percent);
    if (percent === null) throw new Error(`${meta.label} has an invalid percentage.`);
    if (percent.lt(0)) throw new Error(`${meta.label} cannot be a negative percentage.`);
    // The columns are Decimal(7,4) and Decimal(8,2): say so before Postgres rounds or overflows.
    if (percent.gt(100)) throw new Error(`${meta.label} cannot be more than 100%.`);
    if (percent.decimalPlaces() > 4) throw new Error(`${meta.label} takes at most 4 decimal places.`);

    const band = meta.banded ? bandValue(rule.threshold) : null;
    if (meta.banded && band === null) throw new Error(`${meta.label} has an invalid band value.`);
    if (band && (band.decimalPlaces() > 2 || band.gte(1_000_000))) {
      throw new Error(`${meta.label} band must be below 10,00,000 with at most 2 decimal places.`);
    }

    if (rule.category === "OPEN_SIDES") {
      const val = band!.toNumber();
      if (val !== 2 && val !== 2.5 && val !== 3 && val !== 4) {
        throw new Error("Open sides must be 2 (Two Side Open), 2.5 (Corner Plot), 3 (Three Side Open), or 4 (Four Side Open).");
      }
    }
    if (rule.category === "ROAD_WIDTH" && band!.lte(0)) {
      throw new Error("A road width band must be greater than zero.");
    }

    const key = `${rule.category}|${band ? band.toString() : ""}`;
    if (seen.has(key)) {
      throw new Error(`${plcComponentLabel(rule.category, rule.threshold)} is configured twice.`);
    }
    seen.add(key);
  }
}

/**
 * PRD §16.3 and PLC spec §2.2–2.4 — effective PLC is the sum of each distinct
 * applicable category, charged exactly once however many sides qualify.
 *
 * Every category derives from the Plot's own boundaries (PLC spec §4.1), so
 * nothing is picked by hand and no applicability is stored against the Plot:
 * correct the boundary and the PLC corrects itself, which is the revalidation
 * PRD §8.7 asks an authorised Plot correction to perform.
 *
 * This is the only place effective PLC is computed. Screens call it to display
 * and services call it to freeze, so both read the same number from one rule.
 */
export function buildPlcSnapshot(
  boundaries: readonly Boundary[],
  ruleComponents: readonly PlcComponentRule[]
): PlcSnapshot {
  validatePlcComponents(ruleComponents);

  const sides = (list: readonly Boundary[]) => list.map((b) => title(b.side)).join(", ");
  const roads = boundaries.filter((b) => b.kind === "ROAD");
  const parks = boundaries.filter((b) => b.kind === "PARK");
  const playgrounds = boundaries.filter((b) => b.kind === "PLAYGROUND");
  const open = boundaries.filter((b) => isOpenSide(b.kind));

  // PLC spec §5.3 — a Road side with no width cannot be banded, and guessing at
  // the band is exactly the silent fallback that rule forbids.
  const unmeasured = roads.find((r) => !hasBand(r.roadWidthFt));
  if (unmeasured) {
    throw new Error(
      `${title(unmeasured.side)} is a Road with no width recorded, so its PLC band cannot be decided.`
    );
  }
  const widestRoad = roads.reduce<Decimal | null>((max, r) => {
    const width = new D(String(r.roadWidthFt));
    return max === null || width.gt(max) ? width : max;
  }, null);

  const matched = new Map<PlcCategory, { rule: PlcComponentRule; label: string; evidence: string }>();

  /** A banded category charges the highest band the Plot reaches — once. */
  const chargeBand = (category: PlcCategory, reached: Decimal | null, evidence: string) => {
    if (reached === null) return;
    const tiers = ruleComponents
      .filter((c) => c.category === category)
      .sort((a, b) => new D(b.threshold!).cmp(new D(a.threshold!)));
    const index = tiers.findIndex((c) => reached.gte(new D(c.threshold!)));
    if (index === -1) return;
    const hit = tiers[index];
    const baseLabel = plcComponentLabel(category, hit.threshold);
    matched.set(category, {
      rule: hit,
      label: hit.remark ? `${baseLabel} (${hit.remark})` : baseLabel,
      evidence,
    });
  };

  chargeBand(
    "ROAD_WIDTH",
    widestRoad,
    widestRoad === null ? "" : `${sides(roads)} — widest road ${widestRoad.toString()} ft`
  );
  // Two open sides that are two roads meeting are the Corner Plot band (2.5);
  // two opposite roads, or a road with a park beside it, stay Two side open.
  const openSidesCount =
    open.length === 0 ? null : open.length === 2 && roadsMeet(boundaries) ? new D("2.5") : new D(open.length);
  chargeBand("OPEN_SIDES", openSidesCount, open.length > 0 ? `${sides(open)} open` : "");

  /** Park and Playground facing are a single combined green-area PLC category — charged once if any side qualifies. */
  const greenAreas = boundaries.filter((b) => b.kind === "PARK" || b.kind === "PLAYGROUND");
  if (greenAreas.length > 0) {
    const greenRule = greenAreaRule(ruleComponents);
    if (greenRule) {
      matched.set(GREEN_AREA_CATEGORY, {
        rule: greenRule,
        label: greenAreaLabel(parks.length > 0, playgrounds.length > 0),
        evidence: `${sides(greenAreas)} facing`,
      });
    }
  }

  const components: PlcSnapshotComponent[] = [];
  let totalPercent = new D(0);
  for (const category of PLC_CATEGORY_ORDER) {
    const hit = matched.get(category);
    if (!hit) continue;
    const percent = new D(hit.rule.percent);
    components.push({ category, label: hit.label, percent: percent.toFixed(4), evidence: hit.evidence });
    totalPercent = totalPercent.add(percent);
  }

  return { components, totalPercent: new D(totalPercent.toFixed(4)) };
}

/* --------------------------------------------------- restriction and return */

/** Only Not for Sale and Pledge block availability (PRD §15). */
const BLOCKING_RESTRICTIONS: PlotRestriction[] = ["NOT_FOR_SALE", "PLEDGE"];

export function restrictionBlocksSale(restriction: PlotRestriction): boolean {
  return BLOCKING_RESTRICTIONS.includes(restriction);
}

export type ActivationRelease = "RELEASE" | "ALLOCATED" | "RESTRICTED";

/**
 * What activating a Project does to one of its Plots (PRD §16.1).
 *
 * A Plot is created Not Available / Not Yet Released and waits for exactly this
 * moment, so activation releases it rather than making someone click through a
 * hundred Plots to repeat what the activation already said.
 *
 * ALLOCATED is anything already in play — a Hold, a Booking under review, a
 * Booked or Delivered Plot. RESTRICTED is Not for Sale or Pledge, which are
 * decisions someone made about that one Plot; a Project-wide action must not
 * overrule them. Not Yet Released is neither: it is not a restriction anyone
 * chose, it is the absence of this release.
 */
export function releaseOnActivation(
  status: PlotStatus,
  restriction: PlotRestriction
): ActivationRelease {
  if (status !== "NOT_AVAILABLE") return "ALLOCATED";
  if (restrictionBlocksSale(restriction)) return "RESTRICTED";
  return "RELEASE";
}

export type PlotReturn = { status: PlotStatus; message: string | null };

/**
 * The single restriction-aware return used everywhere a Plot comes back —
 * Hold expiry or cancel, Booking rejection, Booking cancellation, Change Plot
 * and acquisition (PRD §15). Booking cancellation and Change Plot add no
 * RESALE tag; the caller passes the tag through unchanged.
 */
export function plotReturnState(restriction: PlotRestriction, restrictionReason?: string | null): PlotReturn {
  if (restrictionBlocksSale(restriction)) {
    return {
      status: "NOT_AVAILABLE",
      message: restrictionReason
        ? `Not Available — ${humaniseRestriction(restriction)}: ${restrictionReason}`
        : `Not Available — ${humaniseRestriction(restriction)}`,
    };
  }
  if (restriction === "NOT_YET_RELEASED") {
    // A released Plot carries no NOT_YET_RELEASED restriction, so this only
    // happens if setup data is inconsistent. Fail visibly rather than silently
    // publishing unreleased inventory.
    return { status: "NOT_AVAILABLE", message: "Not Available — Not Yet Released" };
  }
  return { status: "AVAILABLE", message: null };
}

export function humaniseRestriction(restriction: PlotRestriction): string {
  return {
    NONE: "No restriction",
    NOT_YET_RELEASED: "Not Yet Released",
    NOT_FOR_SALE: "Not for Sale",
    PLEDGE: "Pledge",
  }[restriction];
}

export type ProjectStatus = "SETUP_NOT_ACTIVE" | "ACTIVE" | "SOLD_OUT" | "COMPLETED";

/**
 * A Hold or Booking may only start from an Available, unrestricted Plot in a
 * Project that has been activated (PRD §16.1).
 *
 * Sold Out and Completed still allow it: a returned RESALE Plot in such a
 * Project stays visible and sellable, which is what the Available (Resale)
 * display condition means (PRD §8.8, §16.1).
 */
export function canAllocate(
  status: PlotStatus,
  restriction: PlotRestriction,
  projectStatus: ProjectStatus
): { ok: true } | { ok: false; reason: string } {
  if (projectStatus === "SETUP_NOT_ACTIVE") {
    return {
      ok: false,
      reason:
        "The Project is still Unreleased and cannot accept a Hold or Booking. " +
        "MD must activate the Project first.",
    };
  }
  if (restrictionBlocksSale(restriction)) {
    return { ok: false, reason: `Plot carries an active ${humaniseRestriction(restriction)} restriction.` };
  }
  if (status !== "AVAILABLE") {
    return { ok: false, reason: `Plot is ${status.replaceAll("_", " ").toLowerCase()}, not Available.` };
  }
  return { ok: true };
}

/**
 * What a Plot row should say, which is not always what the Plot column says.
 *
 * canAllocate refuses a Hold or Booking outright while the Project is still
 * Unreleased, so an Available badge on a Plot in such a Project is a promise
 * the system will not keep — nothing can be done with it. The stored status
 * is left exactly as it is; only the reading changes, and it changes back the
 * moment the Project is activated.
 *
 * Every other state is left alone on purpose. Hold, Booked and the rest are
 * more specific facts than "not available", they stay true whatever the Project
 * is doing, and overwriting them would lose the one thing the row is for.
 */
export function displayStatus(
  plotStatus: PlotStatus,
  projectStatus: ProjectStatus | undefined
): { status: PlotStatus; because: string | null } {
  if (plotStatus === "AVAILABLE" && projectStatus === "SETUP_NOT_ACTIVE") {
    return { status: "NOT_AVAILABLE", because: "Project is Unreleased" };
  }
  return { status: plotStatus, because: null };
}

/**
 * A link somebody typed, on its way to becoming an anchor on the Project page.
 *
 * Only http and https come back. A `javascript:` URL in an href runs as soon as
 * it is clicked, and `data:` can carry a whole document — both would turn a
 * text field two people can edit into script execution for everyone who opens
 * the Project. Anything else is refused rather than sanitised, because a link
 * that has to be repaired is a link nobody checked.
 *
 * Returns the trimmed URL, or null for empty input. Throws for a bad one, so
 * the caller cannot store it by forgetting to look.
 */
export function normaliseLink(value: string | null | undefined, label: string): string | null {
  const raw = (value ?? "").trim();
  if (!raw) return null;

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${label} must be a full link starting with https://`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`${label} must start with https:// — ${url.protocol} links are not accepted.`);
  }
  return url.toString();
}

/**
 * "North, East facing" as "N, E facing" — the shorthand a plot is actually
 * described in.
 *
 * Display only. The evidence string is frozen into a Hold or Booking snapshot
 * (PLC spec §7.1), and a record read years later in a dispute is better off
 * spelling the side out. Abbreviating here rather than at the source also means
 * snapshots taken before this still read the same way on screen.
 */
export function shortSides(text: string): string {
  return text.replace(/\b(North|South|East|West)\b/g, (word) => word[0]);
}

/* ----------------------------------------------------------- derived facing */

/**
 * Display-only derivation (PRD §16.2) — never stored, and never a PLC decision.
 * It reads the same boundaries PLC reads, so the words on the row and the
 * percentage beside them can never disagree.
 */
export function derivedFacing(boundaries: readonly Boundary[]): string {
  const roads = boundaries.filter((b) => b.kind === "ROAD");
  const parts: string[] = [];

  if (roads.length > 0) {
    parts.push(`${roads.map((r) => title(r.side)).join(" / ")} road facing`);
  }
  if (roadsMeet(boundaries)) parts.push("Corner");
  if (boundaries.some((b) => b.kind === "PARK")) parts.push("Park facing");
  if (boundaries.some((b) => b.kind === "PLAYGROUND")) parts.push("Playground facing");

  const openSides = boundaries.filter((b) => isOpenSide(b.kind)).length;
  parts.push(`${openSides} open side${openSides === 1 ? "" : "s"}`);
  return parts.join(" · ");
}

function title(side: BoundarySide): string {
  return side.charAt(0) + side.slice(1).toLowerCase();
}
