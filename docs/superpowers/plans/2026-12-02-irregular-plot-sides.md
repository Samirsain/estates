# Irregular Plot Sides Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An Irregular Plot takes its side lengths (North, East, South, West, Other); sq ft / sq yd / sq m, Width × Length and the drawing follow from them.

**Architecture:** Five nullable side columns on `Plot`; `widthFt` / `lengthFt` are saved as the side averages so every existing reader keeps working. One pure domain rule (`sidesSize`) feeds `calculateAreas`; one pure sketch helper feeds a new `IrregularPlotShape` SVG used by the Plot page and the Public Portal.

**Tech Stack:** Next.js (App Router), Prisma/Postgres, `Prisma.Decimal`, node `assert` check scripts.

**Spec:** `docs/superpowers/specs/2026-12-02-irregular-plot-sides-design.md`

## Global Constraints

- 4 sides: width = (N+S)/2, length = (E+W)/2, area = width × length; 30/34/50/46 → 32 × 48 = 1,536 sq ft.
- 5 sides: Other is saved and drawn, never added to the area.
- 3 sides (any three of N/E/S/W, no Other): Heron's formula; 30/40/50 → 600 sq ft; impossible triangles refused.
- A typed exact area (with reason) wins over the sides; the sides are still kept and drawn.
- Exact decimals only (`Prisma.Decimal`), areas rounded to 4 dp as `calculateAreas` does today; `widthFt`/`lengthFt` saved to 3 dp (column scale).
- Side boxes use the existing size entry (`typeDimension` / `parseDimension`: 40'6", inches < 12).
- Migrations: apply to the local trial DB only (`.env.payment-trial`, 127.0.0.1:5433). Never run `migrate dev`, `migrate reset` or `migrate deploy` against Supabase; Render applies it on deploy. Stop the 3002 trial server before `prisma generate` (Windows DLL lock).
- No push; commit on `feature/worksheet-formulas` only.

## Review Focus

1. Inches in a side box (`30'6"`) must reach the rule as 30.5 ft, in the grid and the dialog — Task 1 check.
2. Unticking Irregular after typing sides must clear them, not save them silently — Task 3 step.
3. Editing an old irregular Plot that has only a typed area (no sides) must still save unchanged — Task 2 smoke.
4. Sides plus a typed exact area: the area is the typed one, Width × Length the averages, the drawing the sides — Task 1 check + Task 2 smoke.
5. Three sides named oddly (North, South, East) must still compute and draw — Task 1 check + Task 4 check.

---

### Task 1: Domain rule — sides to size and area

**Files:**
- Modify: `src/lib/domain/inventory.ts` (area section, after `calculateAreas`)
- Test: `src/lib/domain/domain.check.ts`

**Interfaces:**
- Produces:
  - `export type PlotSideLengths = { northFt?: string; eastFt?: string; southFt?: string; westFt?: string; otherFt?: string }` (decimal feet strings, already parsed)
  - `export function sidesSize(sides: PlotSideLengths): { widthFt: Decimal | null; lengthFt: Decimal | null; areaSqFt: Decimal }` — throws `Error` with a plain message when the set is not 3 (no Other) or N+E+S+W (Other optional), when a value is not > 0, or when three sides cannot close.
  - `export function hasSides(sides: PlotSideLengths | undefined): boolean` — any side present.
  - `AreaInput` gains `| { kind: "SIDES"; sides: PlotSideLengths }`; `calculateAreas` handles it via `sidesSize(...).areaSqFt`.

- [ ] **Step 1: Write the failing checks** in `domain.check.ts`:

```ts
const quad = sidesSize({ northFt: "30", southFt: "34", eastFt: "50", westFt: "46" });
assert.equal(quad.widthFt!.toString(), "32");
assert.equal(quad.lengthFt!.toString(), "48");
assert.equal(quad.areaSqFt.toString(), "1536");
assert.equal(sidesSize({ northFt: "30", southFt: "34", eastFt: "50", westFt: "46", otherFt: "6" }).areaSqFt.toString(), "1536", "Other is not added");
const tri = sidesSize({ northFt: "30", eastFt: "40", westFt: "50" });
assert.equal(tri.areaSqFt.toString(), "600");
assert.equal(tri.widthFt, null);
assert.equal(sidesSize({ northFt: "30", southFt: "40", eastFt: "50" }).areaSqFt.toString(), "600", "any three names");
assert.throws(() => sidesSize({ northFt: "10", eastFt: "10", westFt: "30" }), /triangle/);
assert.throws(() => sidesSize({ northFt: "30", eastFt: "40", westFt: "50", otherFt: "5" }), /Other/);
assert.throws(() => sidesSize({ northFt: "30", eastFt: "40" }), /three/);
assert.throws(() => sidesSize({ northFt: "0", eastFt: "40", westFt: "50" }));
assert.equal(sidesSize({ northFt: parseDimension(`30'6"`), southFt: "30.5", eastFt: "40", westFt: "40" }).widthFt!.toString(), "30.5");
assert.equal(calculateAreas({ kind: "SIDES", sides: { northFt: "30", southFt: "34", eastFt: "50", westFt: "46" } }).areaSqYd.toString(), "170.6667");
```

- [ ] **Step 2: Run** `node --import ./prisma/alias-loader.mjs src/lib/domain/domain.check.ts` — Expected: FAIL, `sidesSize` not exported.
- [ ] **Step 3: Implement** `sidesSize`, `hasSides`, the `SIDES` kind. Heron with `Decimal.sqrt()`: `s = (a+b+c)/2; area = sqrt(s(s−a)(s−b)(s−c))`; refuse when any factor ≤ 0. Reuse `measure()` for each value.
- [ ] **Step 4: Run** the same command — Expected: PASS line printed, exit 0.
- [ ] **Step 5: Commit** — `git add src/lib/domain/inventory.ts src/lib/domain/domain.check.ts && git commit -m "Irregular Plot: work out size and area from its sides"`

---

### Task 2: Data and server — save the sides

**Files:**
- Modify: `prisma/schema.prisma` (`model Plot`, after `exactAreaReason`)
- Create: `prisma/migrations/20261202100000_plot_side_lengths/migration.sql`
- Modify: `src/lib/services/inventory-service.ts` (`PlotRow`, `areaInput`, `prepareInventory` row map, `updatePlotDetails` args/before/after/update)
- Modify: `src/app/plots/actions.ts` (`updatePlotDetailsAction` details type gains `sides?: PlotSideLengths`; `prepareInventoryAction` rows already typed `PlotRow`)
- Test: scratchpad smoke script run against the trial DB

**Interfaces:**
- Consumes: `PlotSideLengths`, `sidesSize`, `hasSides` (Task 1).
- Produces: `Plot.sideNorthFt | sideEastFt | sideSouthFt | sideWestFt | sideOtherFt: Decimal(10,3)?`; `PlotRow.sides?: PlotSideLengths`; `updatePlotDetails({ …, sides?: PlotSideLengths })`. Saved `widthFt`/`lengthFt` = `sidesSize` averages `.toFixed(3)` when sides are given (null for three sides), else the typed ones.

- [ ] **Step 1: Schema + migration** — five `Decimal? @db.Decimal(10, 3)` fields; SQL `ALTER TABLE "Plot" ADD COLUMN "sideNorthFt" DECIMAL(10,3), …` (five columns, no backfill).
- [ ] **Step 2: Apply to the trial DB only** — export the vars of `.env.payment-trial`, run `npx prisma migrate status` and confirm it names `127.0.0.1:5433` / `threepct_payment_trial`, then `npx prisma migrate deploy`, then `npx prisma generate` (trial server stopped). Expected: "1 migration applied".
- [ ] **Step 3: Service** — `areaInput`: exact area → `EXACT`; else `hasSides(row.sides)` → `SIDES`; else today's `REGULAR` (the refusal text becomes "enter Width and Length, the sides, or an exact area with a reason"). Both writers store the five sides (`?? null`) and the derived width/length. `updatePlotDetails` `before`/after include `sides` for History.
- [ ] **Step 4: Smoke on the trial DB** (scratchpad script, URL guard 127.0.0.1:5433): `prepareInventory` one Plot with sides 30/34/50/46 → row has width 32.000, length 48.000, areaSqFt 1536.0000, areaSqYd 170.6667; one with 30/40/50 (N/E/W) → width null, area 600; one with sides + exact 1500 "SURVEY" → area 1500, width 32; `updatePlotDetails` on an old exact-only Plot with no sides → saves, area unchanged; a two-side row → refused with "three".
- [ ] **Step 5: Run** `npx tsc --noEmit -p .` — Expected: no output.
- [ ] **Step 6: Commit** — schema, migration, service, actions: `git commit -m "Save an Irregular Plot's side lengths; width and length are their averages"`

---

### Task 3: Entry — Prepare Inventory grid and Edit Plot dialog

**Files:**
- Modify: `src/app/plots/plots-client.tsx` (`GridRow`, `EMPTY_ROW`, `derivePreview`, grid Dimensions cell ~2196, Irregular tick ~2261, grid save map ~2380, Edit dialog form ~1900–1975 and its submit)
- Modify: `src/app/plots/page.tsx:139` and `src/app/plots/[plotId]/page.tsx:716` (initial edit values gain the five sides as strings, `""` when null)

**Interfaces:**
- Consumes: `PlotSideLengths`, `calculateAreas({ kind: "SIDES" })` (Task 1); action shapes (Task 2).
- Produces: `GridRow` / edit form fields `northFt, eastFt, southFt, westFt, otherFt: string` (as typed).

- [ ] **Step 1: Preview** — `derivePreview` row type gains the five strings; order: exact → sides (`parseDimension` each, `kind: "SIDES"`) when any side is typed → W × L. An error reads "Check the sides" for the sides path.
- [ ] **Step 2: Grid row** — when `row.irregular`, the Width × Length pair is replaced by five boxes with placeholders N, E, S, W, Other (`sizeChange`, `aria-label` "North side" …); the sq ft box keeps today's override with the worked-out area as placeholder. Unticking clears the five sides with `exactAreaSqFt`/`exactAreaReason`.
- [ ] **Step 3: Grid save** — rows send `sides` (each `parseDimension(...) || undefined`) only when `r.irregular`; W/L sent only when not irregular-with-sides.
- [ ] **Step 4: Edit dialog** — inside the "Irregular Plot" `<details>` (open when the Plot has sides or an exact area), the five boxes above sq ft + reason; Width/Length fields hidden while any side is typed; submit sends `sides`.
- [ ] **Step 5: Run** `npx tsc --noEmit -p .` — Expected: no output.
- [ ] **Step 6: Commit** — `git commit -m "Irregular tick: enter North, East, South, West and Other"`

---

### Task 4: Display — list, Plot page, drawing, Public Portal

**Files:**
- Create: `src/lib/domain/plot-sketch.ts`
- Create: `src/components/irregular-plot-shape.tsx`
- Modify: `src/app/plots/page.tsx` + list cell in `plots-client.tsx` (~1238): small "Irregular" under W × L when the Plot has sides or an exact area
- Modify: `src/app/plots/[plotId]/page.tsx` (~144 History labels for the five sides; ~783 sides line `N 30' · E 50' · S 34' · W 46' · Other 6'` via `formatDimension`; ~829 drawing choice)
- Modify: `src/app/public/[slug]/page.tsx` (~88 select sides, ~117 `shape`) and `portal-client.tsx` (~37 type, ~387 render)
- Test: `src/lib/domain/domain.check.ts`

**Interfaces:**
- Consumes: `PlotSides` / `plotSides()` from `src/components/plot-shape.tsx` for the boundary labels.
- Produces:
  - `export type SketchSide = "NORTH" | "EAST" | "SOUTH" | "WEST"`
  - `export function sketchEdges(lengths: Partial<Record<SketchSide, number>>): { side: SketchSide; x1: number; y1: number; x2: number; y2: number }[]` — feet units, origin top-left. Four sides: North (0,0)→(N,0), South (0,h)→(S,h), West (0,0)→(0,h), East (N,0)→(S,h), h = (E+W)/2. Three sides: base = North on top (else South at the bottom), West on the base's left end and East on its right (the remaining named side fills whichever end is free); apex by SSS: `x = (a² + b² − c²) / (2a)`, `y = √(b² − x²)`.
  - `IrregularPlotShape({ plotNumber, lengths, sides, other }: { plotNumber: string; lengths: Partial<Record<SketchSide, string>>; sides: PlotSides; other?: string })` — SVG polygon from `sketchEdges`, each edge labelled with its typed length (`formatDimension`) and boundary label; Road edges bold as in `PlotShape`; `other` written under the drawing as "Other side 6'".
  - Public `shape` becomes `{ widthFt: string; lengthFt: string; sides: PlotSides } | { lengths: …; other?: string; sides: PlotSides } | null`.

- [ ] **Step 1: Failing checks** in `domain.check.ts`:

```ts
const q = sketchEdges({ NORTH: 30, SOUTH: 34, EAST: 50, WEST: 46 });
assert.deepEqual(q.find((e) => e.side === "SOUTH"), { side: "SOUTH", x1: 0, y1: 48, x2: 34, y2: 48 });
const t = sketchEdges({ NORTH: 30, WEST: 40, EAST: 50 });
const apex = t.find((e) => e.side === "WEST")!;
assert.equal(Math.round(Math.hypot(apex.x2 - apex.x1, apex.y2 - apex.y1)), 40, "the triangle is drawn true to its lengths");
assert.equal(sketchEdges({ NORTH: 30, SOUTH: 40, EAST: 50 }).length, 3, "odd names still draw");
```

- [ ] **Step 2: Run** domain check — Expected: FAIL, `sketchEdges` not exported.
- [ ] **Step 3: Implement** `sketchEdges`, then `IrregularPlotShape` (scale to the same box size `PlotShape` uses; labels at edge midpoints pushed outward from the centroid).
- [ ] **Step 4: Wire** the Plot page (sides → `IrregularPlotShape`, else W × L → `PlotShape`, else today's message), the sides line, the list "Irregular" tag, History labels, and the Public Portal shape.
- [ ] **Step 5: Run** domain check and `npx tsc --noEmit -p .` — Expected: PASS, no tsc output.
- [ ] **Step 6: Commit** — `git commit -m "Draw an Irregular Plot from its sides on the Plot page and Public Portal"`

---

### Task 5: Verify end to end on the trial server

- [ ] **Step 1:** `npm run trial:dev` (3002). As MD: Prepare Inventory on a trial Project — one row Irregular 30/34/50/46 (area 1,536.00 sq ft, 170.67 sq yd shown before save), one 30'6"/30'6"/40/40, one three-side 30/40/50; save; open each Plot page: sides line, drawing, list tag. Edit one: change South to 36 → area 1,584.00; untick Irregular → sides gone after save.
- [ ] **Step 2:** Public Portal `/public/<project>` sheet shows the same drawing.
- [ ] **Step 3:** `node --import ./prisma/alias-loader.mjs src/lib/domain/domain.check.ts` and `npx tsc --noEmit -p .` once more; report anything that did not run.
