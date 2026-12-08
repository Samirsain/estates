# Irregular Plot — sides in, area and drawing out

**Date:** 2 Dec 2026 · **Asked by:** owner · **Status:** design, for approval

## Why

Irregular Plots today need the MD to work out the sq ft by hand and type it with a
reason; the drawing then says "An irregular Plot has no sides to draw". The owner
wants to type what the layout shows — each side's length — and have sq ft, sq yd
and the drawing follow, with no extra steps.

## What the owner decided (2 Dec 2026)

- Ticking **Irregular** gives one box per side: **North, East, South, West**, and
  **Other** for a fifth side. Any of them can be filled; three-sided Plots exist.
- **4 sides:** Width = (North + South) ÷ 2, Length = (East + West) ÷ 2,
  sq ft = Width × Length — "the same way as now". Example 30', 34', 50', 46' →
  32' × 48' = 1,536 sq ft.
- **5 sides:** the same average of North/South and East/West; Other is saved and
  shown on the drawing, not added to the area.
- **3 sides:** the triangle formula from the three lengths (30', 40', 50' → 600 sq ft).
- Typing the sq ft by hand (today's override, with its reason) stays, for when an
  exact figure is known; it wins over the sides.

## Goals / non-goals

- Goal: sides in → area, sq yd, sq m and drawing out, in the Prepare Inventory grid
  and the Edit Plot dialog. Bulk entry stays one row per Plot.
- Non-goal: true surveyed geometry (angles, diagonals, coordinates). Four or five
  lengths do not fix a shape; the drawing is a labelled sketch, not a survey.
- Anti-goal: anything that makes an ordinary rectangular Plot slower to enter.

## Approaches considered

1. **Five side columns on Plot, Width/Length stored as the averages** *(chosen)* —
   every screen, report, booking and the rate calculator already read
   `widthFt`, `lengthFt` and `areaSqFt`; they keep working untouched. Only entry,
   the Plot page's size line and the drawing learn about sides.
2. Side length on `PlotBoundary` rows — rejected: a boundary row needs a kind
   (Road, Plot…), so a length without a known neighbour could not be saved, and
   there is no "Other" side in `BoundarySide`.
3. One JSON column of sides — rejected: no column types or checks, and every reader
   would parse it.

## Design

**Data.** Migration `20261202100000_plot_side_lengths`: `Plot.sideNorthFt`,
`sideEastFt`, `sideSouthFt`, `sideWestFt`, `sideOtherFt`, all `Decimal(10,3)?`.
No backfill; existing irregular Plots (typed area only) are unchanged.

**Rule** (`src/lib/domain/inventory.ts`, new `AreaInput` kind `SIDES`, exact decimals):
- N, E, S, W all present (Other optional) → width = (N+S)/2, length = (E+W)/2,
  area = width × length. `widthFt` / `lengthFt` are saved as those averages
  (rounded to the column's 3 places; the area uses the unrounded product, 4 dp).
- Exactly three of N/E/S/W and no Other → Heron's formula; refused when the three
  cannot close ("these three sides cannot make a triangle"). `widthFt` / `lengthFt`
  stay empty.
- Anything else (1–2 sides, Other without all four, four that are not N/E/S/W)
  → a plain refusal naming what is missing.
- A typed exact area (with reason) still wins; the sides are then kept for the drawing.
- Side values use the same entry as Width/Length today (`parseDimension`: 40'6",
  inches < 12) and must be > 0.

**Entry.**
- *Prepare Inventory grid:* Irregular ticked → the Width × Length pair becomes five
  small boxes N, E, S, W, Other on the row; the sq ft box shows the worked-out
  area as its placeholder and still accepts a typed override (today's behaviour).
  Unticking clears the sides and the override.
- *Edit Plot dialog:* the "Irregular Plot" disclosure gains the same five boxes
  above the existing sq ft + reason; Width/Length hide while it is irregular with sides.
- Server (`inventory-service.ts` `areaInput`, `prepareInventory`, `updatePlotDetails`)
  validates and saves the sides; History's before/after includes them.

**Display.**
- Plot list Dimensions: the averaged `32' × 48'` with a small "Irregular" under it.
- Plot page Size & Area: the sides line `N 30' · E 50' · S 34' · W 46' · Other 6'`
  above the area.
- Drawing (`src/components/irregular-plot-shape.tsx`, shared by the Plot page and the Public
  Portal sheet): every side drawn to its own length (owner, 2 Dec: the first sketch, with
  West and East at their average height, "sahi nahi"). Four/five sides: North level on top,
  West straight down from its left end, South angled so East closes at its true length; each
  edge labelled with its length and boundary (Road bold); Other written under the drawing.
  Three sides → the triangle drawn true to its lengths.

## Checks

- `domain.check.ts`: 30/34/50/46 → 1,536 sq ft, width 32, length 48; a fifth side
  leaves the area unchanged; 30/40/50 → 600; 10/10/30 refused; Other without four
  refused; two sides refused; a typed area wins.
- Trial DB: migration applied there first (`.env.payment-trial`), a Plot saved and
  edited through the services; never against Supabase. Render runs the migration
  on deploy once pushed.

## Left to the builder

Exact box widths and order in the grid row; the drawing's proportions and label
placement; wording of refusals.

## Amendment — 2 Dec 2026 (owner, later the same day)

- **Other cuts a corner.** With a fifth side the MD picks the corner it cuts: **N-E, N-W, S-W, S-E**
  (`Plot.sideOtherCorner`, enum `PlotCorner`, migration `20261202120000_plot_other_corner`). Other
  without a corner is refused.
- **Entry for five sides = B** (owner, after seeing a cut that did not show): North, East, South,
  West are the Plot's **full** sides, as for any Plot; **Other is the slant across the cut corner**,
  cut at 45°. Area = the four-side area (Width × Length averages) minus Other² ÷ 4 — e.g. 20 × 20
  with Other 8 at N-E → 400 − 16 = 384 sq ft. Other longer than √2 × either side it cuts is refused.
  (An earlier build read N/E as the shortened straight parts; the owner chose full sides instead.)
- **Drawing:** the four full sides as for four sides; the two sides meeting at the chosen corner
  are pulled back by Other ÷ √2 and Other joins them, so the corner shows cut like the owner's
  sketch.
- **Plot Type:** Agricultural added (`PlotType.AGRICULTURAL`, migration
  `20261202130000_plot_type_agricultural`, label maps, Public Portal order); Edit Plot can change the
  Type (refused if that Type + number already exists in the Project).

## Amendment — 8 Dec 2026 (owner): a sixth side for a stepped corner

- Asked for Plot **132TO137** (RD465, Commercial): an L-shape — N 30' (Road), E 89', S 35', W 49', and a
  5' × 40' step cut out of the N-W corner. Owner: draw it "jaise mene img di thi".
- **Other 2** (`Plot.sideOther2Ft`, migration `20261208100000_plot_other2_side`). Other alone stays the
  45° slant. **Other + Other 2 + corner = a step**: Other is the step's East-West edge, Other 2 its
  North-South edge, and N, E, S, W are each edge **as it runs** (the two at the step are the short ones).
- Area, the same averaging as four sides: Width = (N + S + Other) ÷ 2, Length = (E + W + Other 2) ÷ 2,
  area = Width × Length − Other × Other 2. 132TO137: 35 × 89 − 5 × 40 = 2,915 sq ft. Refused: Other 2
  without Other, without the four sides, without a corner, or a step as big as the Plot.
- Drawing: the two corner sides are drawn full (plus Other / Other 2), then the step is cut out, so all
  six edges show at their typed lengths.
- Entry: the Prepare Inventory row shows the O2 box once Other is typed (letters O and O2 in the boxes,
  full names in the tooltip); the Edit Plot dialog has six boxes.
