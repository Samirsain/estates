// Irregular Plot drawing (owner, 2 Dec 2026): a labelled sketch from the sides' lengths, in
// feet, every side drawn to its own length. Four lengths do not fix a shape, so the North-West
// corner is drawn square: North level on top, West straight down from its left end, and South
// leaves West's foot at the angle that makes East its true length (the most level such angle).
// Three sides fix a shape: the triangle is drawn true to its lengths.

export type SketchSide = "NORTH" | "EAST" | "SOUTH" | "WEST" | "OTHER" | "OTHER2";
export type SketchEdge = { side: SketchSide; x1: number; y1: number; x2: number; y2: number };
/** The corner a fifth (Other) side cuts (owner, 2 Dec 2026). */
export type PlotCorner = "NE" | "NW" | "SW" | "SE";

export function sketchEdges(lengths: Partial<Record<SketchSide, number>>, corner?: PlotCorner): SketchEdge[] {
  const named = (["NORTH", "EAST", "SOUTH", "WEST"] as const).filter((side) => (lengths[side] ?? 0) > 0);
  if (named.length === 4 && corner && (lengths.OTHER ?? 0) > 0 && (lengths.OTHER2 ?? 0) > 0) {
    // A stepped corner (owner, 8 Dec 2026): N/E/S/W are the edges as they run, so the two at the
    // corner are drawn full first (plus Other, plus Other 2), then the step is cut out of it.
    const [across, deep] = MEET[corner];
    const full = { NORTH: lengths.NORTH, EAST: lengths.EAST, SOUTH: lengths.SOUTH, WEST: lengths.WEST };
    full[across] = full[across]! + lengths.OTHER!;
    full[deep] = full[deep]! + lengths.OTHER2!;
    return stepCorner(sketchEdges(full), corner, lengths.OTHER!, lengths.OTHER2!);
  }
  if (named.length === 4 && corner && (lengths.OTHER ?? 0) > 0) {
    return cutCorner(sketchEdges({ NORTH: lengths.NORTH, EAST: lengths.EAST, SOUTH: lengths.SOUTH, WEST: lengths.WEST }), corner, lengths.OTHER!);
  }
  if (named.length === 4) {
    const [n, e, s, w] = [lengths.NORTH!, lengths.EAST!, lengths.SOUTH!, lengths.WEST!];
    // South end = (s·cosθ, w + s·sinθ), y down. |South end − North end| = e gives
    // w·sinθ − n·cosθ = (e² − s² − n² − w²) / 2s, i.e. sin(θ − α) = k with α = atan2(n, w).
    // Sides that cannot close (|k| > 1) are clamped: still drawn, East then off its length.
    const reach = Math.hypot(n, w);
    const alpha = Math.atan2(n, w);
    const k = Math.max(-1, Math.min(1, (e * e - s * s - n * n - w * w) / (2 * s * reach)));
    const level = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
    const theta = [alpha + Math.asin(k), alpha + Math.PI - Math.asin(k)]
      .map(level)
      .reduce((best, angle) => (Math.abs(angle) < Math.abs(best) ? angle : best));
    const end = { x: s * Math.cos(theta), y: w + s * Math.sin(theta) };
    return [
      { side: "NORTH", x1: 0, y1: 0, x2: n, y2: 0 },
      { side: "EAST", x1: n, y1: 0, x2: end.x, y2: end.y },
      { side: "SOUTH", x1: 0, y1: w, x2: end.x, y2: end.y },
      { side: "WEST", x1: 0, y1: 0, x2: 0, y2: w },
    ];
  }
  if (named.length !== 3) return [];
  // Base: North on top (apex below), else South at the bottom (apex above). West runs from the
  // base's left end and East from its right; a third side named otherwise takes the free end.
  const base: SketchSide = named.includes("NORTH") ? "NORTH" : "SOUTH";
  const rest = named.filter((side) => side !== base);
  const left = rest.includes("WEST") ? "WEST" : rest.find((side) => side !== "EAST")!;
  const right = rest.find((side) => side !== left)!;
  const a = lengths[base]!;
  const b = lengths[left]!;
  const c = lengths[right]!;
  const apexX = (a * a + b * b - c * c) / (2 * a);
  const rise = Math.sqrt(Math.max(0, b * b - apexX * apexX));
  const baseY = base === "NORTH" ? 0 : rise;
  const apexY = base === "NORTH" ? rise : 0;
  return [
    { side: base, x1: 0, y1: baseY, x2: a, y2: baseY },
    { side: left, x1: 0, y1: baseY, x2: apexX, y2: apexY },
    { side: right, x1: a, y1: baseY, x2: apexX, y2: apexY },
  ];
}

/**
 * Other cuts one corner (owner, 2 Dec 2026, entry B): the four full sides are drawn as above,
 * then each of the two sides meeting at that corner is pulled back by Other ÷ √2 from it and
 * Other joins the two new ends — a 45° cut on a square corner.
 */
/** The two sides meeting at each corner: the North/South one first, then East/West. */
const MEET = { NE: ["NORTH", "EAST"], NW: ["NORTH", "WEST"], SW: ["SOUTH", "WEST"], SE: ["SOUTH", "EAST"] } as const;

/** The corner's two sides, and a pull that takes `by` feet off a side from the corner end. */
function atCorner(edges: SketchEdge[], corner: PlotCorner) {
  const [a, b] = MEET[corner].map((side) => edges.find((e) => e.side === side)!);
  // The corner is the end the two sides share.
  const ends = (e: SketchEdge) => [[e.x1, e.y1], [e.x2, e.y2]] as const;
  const same = (p: readonly number[], q: readonly number[]) => Math.abs(p[0] - q[0]) < 1e-9 && Math.abs(p[1] - q[1]) < 1e-9;
  const at = ends(a).find((p) => ends(b).some((q) => same(p, q)))!;
  const pull = (e: SketchEdge, by: number) => {
    const atStart = same([e.x1, e.y1], at);
    const [fx, fy] = atStart ? [e.x2, e.y2] : [e.x1, e.y1];
    const length = Math.hypot(at[0] - fx, at[1] - fy) || 1;
    const t = Math.min(by, length) / length;
    const tip = [at[0] + (fx - at[0]) * t, at[1] + (fy - at[1]) * t] as const;
    const edge: SketchEdge = atStart ? { ...e, x1: tip[0], y1: tip[1] } : { ...e, x2: tip[0], y2: tip[1] };
    return { edge, tip };
  };
  return { a, b, at, pull };
}

function cutCorner(edges: SketchEdge[], corner: PlotCorner, other: number): SketchEdge[] {
  const { a, b, pull } = atCorner(edges, corner);
  const leg = other / Math.SQRT2;
  const cutA = pull(a, leg);
  const cutB = pull(b, leg);
  return [
    ...edges.map((e) => (e === a ? cutA.edge : e === b ? cutB.edge : e)),
    { side: "OTHER", x1: cutA.tip[0], y1: cutA.tip[1], x2: cutB.tip[0], y2: cutB.tip[1] },
  ];
}

/**
 * A stepped corner (owner, 8 Dec 2026): the North/South side loses Other from the corner and the
 * East/West side loses Other 2; the step's inner point sits Other and Other 2 in from the corner.
 * Other 2 runs from the North/South side's new end to it, Other from the East/West side's.
 */
function stepCorner(edges: SketchEdge[], corner: PlotCorner, other: number, other2: number): SketchEdge[] {
  const { a, b, at, pull } = atCorner(edges, corner);
  const cutA = pull(a, other);
  const cutB = pull(b, other2);
  const inner = [cutA.tip[0] + cutB.tip[0] - at[0], cutA.tip[1] + cutB.tip[1] - at[1]];
  return [
    ...edges.map((e) => (e === a ? cutA.edge : e === b ? cutB.edge : e)),
    { side: "OTHER2", x1: cutA.tip[0], y1: cutA.tip[1], x2: inner[0], y2: inner[1] },
    { side: "OTHER", x1: cutB.tip[0], y1: cutB.tip[1], x2: inner[0], y2: inner[1] },
  ];
}

/** What a W × L drawing needs to know of each side: is it a Road, and how wide. */
export type RoadSides = Partial<Record<"NORTH" | "EAST" | "SOUTH" | "WEST", { road: boolean; roadFt?: number }>>;

/**
 * The Primary Road (owner, 3 Dec 2026): Width is the side on it. The widest Road wins; a tie,
 * or Roads with no width typed, go to North/South (the drawing as it always was). No Road, none.
 */
export function primaryRoadSide(sides: RoadSides): "NORTH" | "EAST" | "SOUTH" | "WEST" | null {
  let best: "NORTH" | "EAST" | "SOUTH" | "WEST" | null = null;
  for (const side of ["NORTH", "SOUTH", "EAST", "WEST"] as const) {
    const s = sides[side];
    if (s?.road && (best === null || (s.roadFt ?? 0) > (sides[best]!.roadFt ?? 0))) best = side;
  }
  return best;
}
