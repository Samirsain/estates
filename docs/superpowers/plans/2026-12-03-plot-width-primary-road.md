# Plot Width on the Primary Road Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Draw a W × L Plot with its Width along its Primary Road, and label Width inputs "(Primary Road)".

**Architecture:** A pure `primaryRoadSide()` in `plot-sketch.ts` picks the side; `plotSides()` carries each Road side's width; `PlotShape` swaps the drawn horizontal/vertical spans and labels when the pick is East or West.

**Tech Stack:** Next.js / React / TypeScript, SVG; checks are `node:assert` in `src/lib/domain/domain.check.ts`.

**Spec:** `docs/superpowers/specs/2026-12-03-plot-width-primary-road-design.md`

## Global Constraints
- Primary Road = Road side with the widest Road width; tie or missing widths → a North/South road wins; no road → none.
- Copy: `Width ft (Primary Road)` (Add/Edit Plot dialog), `Width (Primary Road)` (Prepare Inventory placeholder).
- No schema change, no migration; Irregular Plot drawing untouched.

## Review Focus
- Corner Plot, North 30 ft + West 30 ft (tie) → North wins, drawing unchanged.
- Corner Plot, North 20 ft + West 30 ft → West wins, drawing turns.
- Road side with no width typed → counts as 0, loses to any typed width; alone it still wins.
- Public Portal sheet (`narrow`) turns the same way as the CRM page.
- Plot with no road at all → unchanged.

---

### Task 1: Pick the Primary Road

**Files:**
- Modify: `src/lib/domain/plot-sketch.ts` (append)
- Test: `src/lib/domain/domain.check.ts` (beside the `sketchEdges` checks, ~line 3256)

**Interfaces:**
- Produces: `export type RoadSides = Partial<Record<"NORTH" | "EAST" | "SOUTH" | "WEST", { road: boolean; roadFt?: number }>>;`
  `export function primaryRoadSide(sides: RoadSides): "NORTH" | "EAST" | "SOUTH" | "WEST" | null`

- [ ] **Step 1: Failing checks**
```ts
assert.equal(primaryRoadSide({ WEST: { road: true, roadFt: 30 }, EAST: { road: false } }), "WEST", "P-19");
assert.equal(primaryRoadSide({ NORTH: { road: true, roadFt: 30 }, WEST: { road: true, roadFt: 30 } }), "NORTH", "tie → N/S");
assert.equal(primaryRoadSide({ NORTH: { road: true, roadFt: 20 }, WEST: { road: true, roadFt: 30 } }), "WEST", "wider wins");
assert.equal(primaryRoadSide({ EAST: { road: true } }), "EAST", "no width, only road");
assert.equal(primaryRoadSide({ NORTH: { road: false } }), null, "no road");
```
- [ ] **Step 2:** `node --import ./prisma/alias-loader.mjs src/lib/domain/domain.check.ts` → fails (not exported).
- [ ] **Step 3:** Implement: order candidates N, S, E, W; keep the first with the strictly greatest `roadFt ?? 0`.
- [ ] **Step 4:** Same command → passes.

### Task 2: Turn the drawing and label the inputs

**Files:**
- Modify: `src/components/plot-shape.tsx` (`PlotSides` type, `plotSides()`, `PlotShape` spans + width/length label positions)
- Modify: `src/app/plots/plots-client.tsx:2051` (`Width ft` → `Width ft (Primary Road)`), `:2361` (placeholder `Width` → `Width (Primary Road)`)

**Interfaces:**
- Consumes: `primaryRoadSide`, `RoadSides` from Task 1.
- `PlotSides` value gains `roadFt?: number` (set only for a ROAD with a width).

- [ ] **Step 1:** `plotSides()` sets `roadFt: Number(b.roadWidthFt)` for a ROAD with a width.
- [ ] **Step 2:** In `PlotShape`, `turned = ["EAST","WEST"].includes(primaryRoadSide(sides))`; horizontal span = `turned ? l : w`, vertical = `turned ? w : l`; N/S edge labels show `turned ? lengthFt : widthFt`, E/W show the other. aria-label unchanged.
- [ ] **Step 3:** Labels in `plots-client.tsx` as listed.
- [ ] **Step 4:** `npx tsc --noEmit` clean; `domain.check.ts` passes.
- [ ] **Step 5:** See it: trial server 3002 Plot page with a West-road W × L Plot shows Width on West; Edit Plot shows `Width ft (Primary Road)`.
- [ ] **Step 6:** Commit (local only, no push).
