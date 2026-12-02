// Irregular Plot drawing (owner, 2 Dec 2026): a labelled sketch from the sides' lengths, in
// feet, every side drawn to its own length. Four lengths do not fix a shape, so the North-West
// corner is drawn square: North level on top, West straight down from its left end, and South
// leaves West's foot at the angle that makes East its true length (the most level such angle).
// Three sides fix a shape: the triangle is drawn true to its lengths.

export type SketchSide = "NORTH" | "EAST" | "SOUTH" | "WEST";
export type SketchEdge = { side: SketchSide; x1: number; y1: number; x2: number; y2: number };

export function sketchEdges(lengths: Partial<Record<SketchSide, number>>): SketchEdge[] {
  const named = (Object.keys(lengths) as SketchSide[]).filter((side) => (lengths[side] ?? 0) > 0);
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
