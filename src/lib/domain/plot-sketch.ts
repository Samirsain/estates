// Irregular Plot drawing (owner, 2 Dec 2026): a labelled sketch from the sides' lengths, in
// feet. Four lengths do not fix a shape, so four sides are drawn North on top and South below
// at their own lengths, joined on the West edge, the height being the East/West average. Three
// sides do fix one: the triangle is drawn true to its lengths.

export type SketchSide = "NORTH" | "EAST" | "SOUTH" | "WEST";
export type SketchEdge = { side: SketchSide; x1: number; y1: number; x2: number; y2: number };

export function sketchEdges(lengths: Partial<Record<SketchSide, number>>): SketchEdge[] {
  const named = (Object.keys(lengths) as SketchSide[]).filter((side) => (lengths[side] ?? 0) > 0);
  if (named.length === 4) {
    const north = lengths.NORTH!;
    const south = lengths.SOUTH!;
    const height = (lengths.EAST! + lengths.WEST!) / 2;
    return [
      { side: "NORTH", x1: 0, y1: 0, x2: north, y2: 0 },
      { side: "EAST", x1: north, y1: 0, x2: south, y2: height },
      { side: "SOUTH", x1: 0, y1: height, x2: south, y2: height },
      { side: "WEST", x1: 0, y1: 0, x2: 0, y2: height },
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
