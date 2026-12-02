// An Irregular Plot drawn from its sides (owner, 2 Dec 2026): each edge carries its own typed
// length and what it abuts; a Road edge is bold, as in PlotShape. Four or five sides are a
// sketch (lengths alone do not fix the shape); three are drawn true. Shared by the CRM Plot
// page and the Public Portal sheet.

import { sketchEdges, type PlotCorner, type SketchSide } from "@/lib/domain/plot-sketch";
import { formatDimension } from "@/lib/tasks";
import type { PlotSides } from "./plot-shape";

export function IrregularPlotShape({
  plotNumber,
  lengths,
  sides,
  other,
  corner,
}: {
  plotNumber: string;
  /** Decimal feet as saved, per side; empty or missing sides are left out. */
  lengths: Partial<Record<SketchSide, string>>;
  sides: PlotSides;
  /** The fifth side: drawn at its corner when one is chosen, else written under the drawing. */
  other?: string;
  /** The corner Other cuts (owner, 2 Dec 2026). */
  corner?: PlotCorner;
}) {
  const typed: Partial<Record<SketchSide, string>> = { ...lengths, OTHER: other };
  const near = (side: SketchSide) => (side === "OTHER" ? undefined : sides[side]);
  const otherDrawn = Boolean(other && corner);
  const feet: Partial<Record<SketchSide, number>> = {};
  for (const [side, value] of Object.entries(lengths) as [SketchSide, string | undefined][]) {
    if (value && Number(value) > 0) feet[side] = Number(value);
  }
  if (otherDrawn) feet.OTHER = Number(other);
  const edges = sketchEdges(feet, otherDrawn ? corner : undefined);
  if (edges.length === 0) return null;

  const xs = edges.flatMap((e) => [e.x1, e.x2]);
  const ys = edges.flatMap((e) => [e.y1, e.y2]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const spanX = Math.max(...xs) - minX;
  const spanY = Math.max(...ys) - minY;
  // The same drawing size as PlotShape; labels sit outside the edges, so the margin is wide.
  const scale = 147 / Math.max(spanX, spanY, 1);
  const pad = 120;
  const px = (v: number) => pad + (v - minX) * scale;
  const py = (v: number) => pad + (v - minY) * scale;
  const width = spanX * scale + pad * 2;
  const height = spanY * scale + pad * 2;
  const cx = xs.reduce((sum, v) => sum + px(v), 0) / xs.length;
  const cy = ys.reduce((sum, v) => sum + py(v), 0) / ys.length;

  const spoken = edges
    .map((e) => `${e.side.toLowerCase()} ${formatDimension(typed[e.side]!)}${near(e.side) ? `, ${near(e.side)!.label}` : ""}`)
    .join("; ");

  return (
    <figure className="m-0 w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ maxWidth: `${width}px` }}
        className="mx-auto block h-auto w-full overflow-visible text-foreground"
        role="img"
        aria-label={`Plot ${plotNumber}, irregular: ${spoken}${other && !otherDrawn ? `; other side ${formatDimension(other)}` : ""}`}
      >
        {edges.map((e) => (
          <line
            key={e.side}
            x1={px(e.x1)}
            y1={py(e.y1)}
            x2={px(e.x2)}
            y2={py(e.y2)}
            strokeWidth={near(e.side)?.road ? 3 : 1.5}
            className={near(e.side)?.road ? "stroke-current" : "stroke-border"}
          />
        ))}
        <text x={cx} y={cy} textAnchor="middle" dominantBaseline="middle" className="fill-current text-[15px] font-bold tabular-nums">
          {plotNumber}
        </text>
        {/* Each edge's letter, length and neighbour, just outside its middle. */}
        {edges.map((e) => {
          const mx = (px(e.x1) + px(e.x2)) / 2;
          const my = (py(e.y1) + py(e.y2)) / 2;
          const dx = mx - cx;
          const dy = my - cy;
          const away = Math.hypot(dx, dy) || 1;
          const lx = mx + (dx / away) * 22;
          const ly = my + (dy / away) * 22;
          const anchor = Math.abs(dx) > Math.abs(dy) * 1.5 ? (dx > 0 ? "start" : "end") : "middle";
          return (
            <text
              key={e.side}
              x={lx}
              y={ly}
              textAnchor={anchor}
              dominantBaseline="middle"
              className="text-[11px] tabular-nums"
              fill="currentColor"
            >
              <tspan className="font-bold">{e.side === "OTHER" ? "Other" : e.side.charAt(0)}</tspan>
              <tspan className="font-medium">{` ${formatDimension(typed[e.side]!)}`}</tspan>
              {near(e.side) && <tspan className="text-foreground/75">{` · ${near(e.side)!.label}`}</tspan>}
            </text>
          );
        })}
      </svg>
      {other && !otherDrawn && <figcaption className="mt-1 text-center text-xs text-muted-foreground">Other side {formatDimension(other)}</figcaption>}
    </figure>
  );
}
