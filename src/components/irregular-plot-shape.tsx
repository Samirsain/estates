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
  other2,
  corner,
}: {
  plotNumber: string;
  /** Decimal feet as saved, per side; empty or missing sides are left out. */
  lengths: Partial<Record<SketchSide, string>>;
  sides: PlotSides;
  /** The fifth side: drawn at its corner when one is chosen, else written under the drawing. */
  other?: string;
  /** The sixth side (owner, 8 Dec 2026): with Other, a step at the corner. */
  other2?: string;
  /** The corner Other cuts (owner, 2 Dec 2026). */
  corner?: PlotCorner;
}) {
  const typed: Partial<Record<SketchSide, string>> = { ...lengths, OTHER: other, OTHER2: other2 };
  const near = (side: SketchSide) => (side === "OTHER" || side === "OTHER2" ? undefined : sides[side]);
  const otherDrawn = Boolean(other && corner);
  const feet: Partial<Record<SketchSide, number>> = {};
  for (const [side, value] of Object.entries(lengths) as [SketchSide, string | undefined][]) {
    if (value && Number(value) > 0) feet[side] = Number(value);
  }
  if (otherDrawn) feet.OTHER = Number(other);
  if (otherDrawn && other2) feet.OTHER2 = Number(other2);
  const edges = sketchEdges(feet, otherDrawn ? corner : undefined);
  if (edges.length === 0) return null;

  const xs = edges.flatMap((e) => [e.x1, e.x2]);
  const ys = edges.flatMap((e) => [e.y1, e.y2]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const spanX = Math.max(...xs) - minX;
  const spanY = Math.max(...ys) - minY;
  // The same drawing size as PlotShape; labels sit outside the edges, so the margin is wide.
  // A step (owner, 8 Dec 2026) on a long, narrow Plot was a few pixels wide at the usual size, so
  // a stepped drawing gives its short side at least 100 (its long side at most 260).
  const span = Math.max(spanX, spanY, 1);
  const scale = feet.OTHER2
    ? Math.min(260 / span, Math.max(147 / span, 100 / Math.max(Math.min(spanX, spanY), 1)))
    : 147 / span;
  const pad = 120;
  const px = (v: number) => pad + (v - minX) * scale;
  const py = (v: number) => pad + (v - minY) * scale;
  const width = spanX * scale + pad * 2;
  const height = spanY * scale + pad * 2;
  const cx = xs.reduce((sum, v) => sum + px(v), 0) / xs.length;
  const cy = ys.reduce((sum, v) => sum + py(v), 0) / ys.length;
  // A step (owner, 8 Dec 2026, Plot 132TO137): its two edges show only their length, each just
  // outside its own line (on the step's open side), and the Plot No. moves into the wide part —
  // halfway from the step's inner point to the far corner — clear of the step.
  const floor = edges.find((e) => e.side === "OTHER");
  const wall = edges.find((e) => e.side === "OTHER2");
  const step = floor && wall && corner ? { floor, wall, inner: { x: floor.x2, y: floor.y2 } } : null;
  const name = step
    ? {
        x: (px(step.inner.x) + px(corner!.endsWith("W") ? Math.max(...xs) : minX)) / 2,
        y: (py(step.inner.y) + py(corner!.startsWith("N") ? Math.max(...ys) : minY)) / 2,
      }
    : { x: cx, y: cy };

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
        <text x={name.x} y={name.y} textAnchor="middle" dominantBaseline="middle" className="fill-current text-[15px] font-bold tabular-nums">
          {plotNumber}
        </text>
        {/* Each edge's letter, length and neighbour, just outside its middle. */}
        {edges.map((e) => {
          const mx = (px(e.x1) + px(e.x2)) / 2;
          const my = (py(e.y1) + py(e.y2)) / 2;
          if (step && (e === step.floor || e === step.wall)) {
            // Outside = towards the other step edge's free end: the wall's label sits on the step's
            // open side of it, the floor's label above (or below) it.
            const partner = e === step.floor ? step.wall : step.floor;
            const nx = partner.x1 - step.inner.x;
            const ny = partner.y1 - step.inner.y;
            const across = Math.abs(nx) > Math.abs(ny);
            return (
              <text
                key={e.side}
                x={mx + (across ? Math.sign(nx) * 6 : 0)}
                y={my + (across ? 0 : Math.sign(ny) * 4)}
                textAnchor={across ? (nx < 0 ? "end" : "start") : "middle"}
                dominantBaseline={across ? "middle" : ny < 0 ? "auto" : "hanging"}
                className="text-[11px] font-medium tabular-nums"
                fill="currentColor"
              >
                {formatDimension(typed[e.side]!)}
              </text>
            );
          }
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
              <tspan className="font-bold">{e.side === "OTHER" ? "Other" : e.side === "OTHER2" ? "Other 2" : e.side.charAt(0)}</tspan>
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
