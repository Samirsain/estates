// Irregular Plot drawing (owner, 2 Dec 2026): a labelled sketch from the sides' lengths, in
// feet, every side drawn to its own length. Four lengths do not fix a shape, so the North-West
// corner is drawn square: North level on top, West straight down from its left end, and South
// leaves West's foot at the angle that makes East its true length (the most level such angle).
// Three sides fix a shape: the triangle is drawn true to its lengths.

export type SketchSide = "NORTH" | "EAST" | "SOUTH" | "WEST" | "OTHER";
export type SketchEdge = { side: SketchSide; x1: number; y1: number; x2: number; y2: number };
/** The corner a fifth (Other) side cuts (owner, 2 Dec 2026). */
export type PlotCorner = "NE" | "NW" | "SW" | "SE";

export function sketchEdges(lengths: Partial<Record<SketchSide, number>>, corner?: PlotCorner): SketchEdge[] {
  const named = (["NORTH", "EAST", "SOUTH", "WEST"] as const).filter((side) => (lengths[side] ?? 0) > 0);
  if (named.length === 4 && corner && (lengths.OTHER ?? 0) > 0) return cutCorner(lengths as Record<SketchSide, number>, corner);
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
 * Other cuts one corner; the other three are square. The two uncut sides give the full
 * width and length; each cut side keeps its own length and Other joins their ends (drawn
 * at the gap's length, labelled with its typed one). y runs down, North on top.
 */
function cutCorner(l: Record<SketchSide, number>, corner: PlotCorner): SketchEdge[] {
  const width = corner.startsWith("N") ? l.SOUTH : l.NORTH;
  const length = corner.endsWith("E") ? l.WEST : l.EAST;
  const edge = (side: SketchSide, x1: number, y1: number, x2: number, y2: number): SketchEdge => ({ side, x1, y1, x2, y2 });
  switch (corner) {
    case "NE":
      return [
        edge("NORTH", 0, 0, l.NORTH, 0),
        edge("OTHER", l.NORTH, 0, width, length - l.EAST),
        edge("EAST", width, length - l.EAST, width, length),
        edge("SOUTH", 0, length, width, length),
        edge("WEST", 0, 0, 0, length),
      ];
    case "NW":
      return [
        edge("NORTH", width - l.NORTH, 0, width, 0),
        edge("EAST", width, 0, width, length),
        edge("SOUTH", 0, length, width, length),
        edge("WEST", 0, length - l.WEST, 0, length),
        edge("OTHER", 0, length - l.WEST, width - l.NORTH, 0),
      ];
    case "SW":
      return [
        edge("NORTH", 0, 0, width, 0),
        edge("EAST", width, 0, width, length),
        edge("SOUTH", width - l.SOUTH, length, width, length),
        edge("OTHER", 0, l.WEST, width - l.SOUTH, length),
        edge("WEST", 0, 0, 0, l.WEST),
      ];
    case "SE":
      return [
        edge("NORTH", 0, 0, width, 0),
        edge("EAST", width, 0, width, l.EAST),
        edge("OTHER", width, l.EAST, l.SOUTH, length),
        edge("SOUTH", 0, length, l.SOUTH, length),
        edge("WEST", 0, 0, 0, length),
      ];
  }
}
