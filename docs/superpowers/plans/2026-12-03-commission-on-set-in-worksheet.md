# Commission ON without a rate — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Project's Commission / Loyalty can be ticked ON with no rate; Bookings then get lines with no % whose amount the MD sets and pays in the Payment Worksheet.

**Architecture:** `CommissionRecord.percent` becomes nullable; frozen terms carry `directEnabled` / `loyaltyEnabled`, so the engine makes a line with `percent: null` when a benefit is on but has no rate. Every reader shows a null % as "Set by MD"; the worksheet starts that CM box empty and already refuses Pay without a saved ₹ amount.

**Tech Stack:** Next.js 15, Prisma/Postgres, TypeScript; checks are `node:assert` files run with `node --import ./prisma/alias-loader.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-03-commission-on-set-in-worksheet-design.md`

## Global Constraints
- Ticked + empty Commission / Loyalty is allowed **only while the worksheet is on** (`paymentTrialEnabled()`); otherwise today's "needs a rate" message.
- Royalty ticked still needs a number. Disabled never carries a rate. A typed rate keeps today's checks (> 0, ≤ 5 / ≤ 3, ≤ 4 dp).
- A null % reads **"Set by MD"** on every staff screen and in history; never 0%.
- Copy: Project box placeholder `Set in Payment Worksheet`; Active summary `On · set in worksheet`.
- Migration only via files + `migrate deploy`: trial DB (env from `.env.payment-trial` exported) now; Render on push. Never `migrate dev`, never a shadow DB, never Supabase by hand.
- DB checks run only as `node --env-file=.env.payment-trial --import ./prisma/alias-loader.mjs <file>`.

## Review Focus
- Booking on a blank-rate Project is approved → its Direct line has `percent` null and the worksheet lists it with an empty CM (Task 5 pins it).
- Paying that line before an amount is saved → refused "Set the commission amount first." (Task 5).
- Reassessment of an unchanged null-% line → no supersede churn (Task 2 `samePercent` check).
- Worksheet turned off later with null-% lines present → staff screens still render "Set by MD", nothing crashes (Task 2 label helper covers every reader; tsc proves coverage).
- Direct ticked blank + Loyalty with a rate → saves without the MD-exception reason (Task 1).

---

### Task 1: Domain — validation, frozen terms, generator, label

**Files:**
- Modify: `src/lib/domain/commission.ts` (`FrozenTerms`, `validateCommissionTerms`, `needsLoyaltyException`, component `percent`, `generateCommission`, totals)
- Test: `src/lib/domain/domain.check.ts` (beside the `termsIn` / `T(...)` checks, ~1240 and ~1110)

**Interfaces:**
- Produces:
  - `FrozenTerms = { version: number; directPercent: string | null; loyaltyPercent: string | null; directEnabled?: boolean; loyaltyEnabled?: boolean }` — a missing flag means `percent !== null` (old literals keep working).
  - `validateCommissionTerms(t: CommissionTermsInput, opts?: { blankRateAllowed?: boolean }): Check` — `null` or blank string = no rate.
  - Component `percent: string | null`; totals skip null.
  - `commissionRateLabel(percent: { toFixed(dp: number): string } | string | null, dp = 2): string` → `"Set by MD"` or `"3.00%"`.

- [ ] **Step 1: Failing checks**
```ts
assert.equal(validateCommissionTerms(termsIn({ directPercent: null })).ok, false, "no rate without the worksheet");
assert.ok(validateCommissionTerms(termsIn({ directPercent: null }), { blankRateAllowed: true }).ok, "ticked, set in worksheet");
assert.ok(validateCommissionTerms(termsIn({ directPercent: "  " }), { blankRateAllowed: true }).ok, "blank = no rate");
assert.ok(validateCommissionTerms(termsIn({ directPercent: null, loyaltyPercent: "3" }), { blankRateAllowed: true }).ok, "no exception when Direct has no rate");
assert.equal(validateCommissionTerms(termsIn({ directPercent: "0" }), { blankRateAllowed: true }).ok, false, "still never 0%");
assert.deepEqual(
  comps(generateCommission({ ...base, buyerPersonId: null, soldByType: "MEMBER", soldByPersonId: "seller", terms: { ...T(null, null), directEnabled: true } })),
  ["DIRECT|SELLING_MEMBER|seller|null|25|DIRECT/THIRD_PARTY/V2/MD@25"]
);
assert.deepEqual(comps(generateCommission({ ...base, buyerPersonId: null, soldByType: "MEMBER", soldByPersonId: "seller", terms: T(null, "1") })), [], "null without the flag is Disabled");
assert.equal(commissionRateLabel(null), "Set by MD");
assert.equal(commissionRateLabel("3"), "3.00%");
```
- [ ] **Step 2:** `node --import ./prisma/alias-loader.mjs src/lib/domain/domain.check.ts` → FAIL (export / assertion).
- [ ] **Step 3:** Implement. Rule text with no rate: `${TYPE}/${rule}/${v}/MD@${milestone}`. `needsLoyaltyException`: false when Loyalty has no rate or Direct is enabled without a rate; true when Direct disabled (as today).
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** Commit `Commission: a ticked benefit may have no rate — the line is set by MD`.

### Task 2: Schema, migration, constraint, every reader

**Files:**
- Modify: `prisma/schema.prisma` (`CommissionRecord.percent Decimal? @db.Decimal(7, 4)`)
- Create: `prisma/migrations/20261203120000_commission_percent_optional/migration.sql` → `ALTER TABLE "CommissionRecord" ALTER COLUMN "percent" DROP NOT NULL;`
- Modify: `prisma/constraints.sql` `commission_percent_bounds` → `CHECK (("percent" IS NULL AND "type" IN ('DIRECT','LOYALTY')) OR ("percent" >= 0 AND (…today's bounds…)))`
- Modify: `src/lib/services/commission-service.ts` (`termsOf` fills `directEnabled`/`loyaltyEnabled`; reassessment uses `samePercent`; labels/history via `commissionRateLabel` / `?.toFixed(4) ?? null`), `src/lib/services/worksheet-commission-service.ts` (`WorksheetCommission.percent: string | null`), `src/app/bookings/actions.ts:1197`, `src/app/members/[id]/page.tsx`, `src/app/customers/[id]/page.tsx`, `src/lib/services/report-service.ts`, `src/app/calculator/page.tsx` (+ client null → "Set by MD"), and whatever else `tsc` names.

**Interfaces:**
- Consumes: Task 1 `commissionRateLabel`, `FrozenTerms` flags.
- Produces: `samePercent(a: string | null, b: { toString(): string } | null): boolean` (exported from `commission.ts`, null = null).

- [ ] **Step 1: Failing check** in `domain.check.ts`: `assert.ok(samePercent(null, null)); assert.ok(!samePercent("3", null)); assert.ok(samePercent("3", "3.0000"));` → run → FAIL.
- [ ] **Step 2:** Implement `samePercent`; run → PASS.
- [ ] **Step 3:** Schema + migration + constraint. Stop the 3000 / 3002 dev servers first (they lock the Prisma DLL; if an orphan stays, ask the user to stop it), then `npx prisma generate`.
- [ ] **Step 4:** `npx tsc --noEmit` → lists each `percent` reader; fix each with the helpers until clean.
- [ ] **Step 5:** Trial DB only: export `.env.payment-trial` vars, `npx prisma migrate deploy` then `npx prisma db execute --file prisma/constraints.sql --url <trial DIRECT_URL>`. Expected: migration applied, constraints run without error.
- [ ] **Step 6:** `domain.check.ts` PASS; `node --env-file=.env.payment-trial --import ./prisma/alias-loader.mjs prisma/payment-trial.check.ts` PASS.
- [ ] **Step 7:** Commit `Commission line % may be empty (set by MD); every screen reads it as Set by MD`.

### Task 3: Worksheet CM box with no rate

**Files:**
- Modify: `src/lib/domain/payment-percent.ts` (`shownCm` takes `percent: string | null`)
- Modify: `src/app/payment-calculator/payment-calculator-client.tsx` (`withCm`, CM row default)
- Test: `src/lib/domain/payment-percent.check.ts`

- [ ] **Step 1: Failing checks**
```ts
assert.equal(shownCm({ total: "1,00,000", saved: null, percent: null, inPercent: false }), "");
assert.equal(shownCm({ total: "1,00,000", saved: null, percent: null, inPercent: true }), "");
assert.equal(shownCm({ total: "1,00,000", saved: "2000", percent: null, inPercent: false }), "2,000");
```
- [ ] **Step 2:** `node --import ./prisma/alias-loader.mjs src/lib/domain/payment-percent.check.ts` → FAIL (type/assert).
- [ ] **Step 3:** Implement; client passes the nullable percent through.
- [ ] **Step 4:** Same command → PASS; `npx tsc --noEmit` clean.
- [ ] **Step 5:** Commit `Worksheet: a line with no rate starts with an empty CM`.

### Task 4: Project form — box only when ticked; blank saves while the worksheet is on

**Files:**
- Modify: `src/app/projects/[id]/page.tsx` (pass `blankRateAllowed={paymentTrialEnabled()}` to `CommissionSettings`)
- Modify: `src/app/projects/[id]/commission-settings.tsx` (`RateField` and Royalty render their input only when ticked; Commission / Loyalty placeholder `Set in Payment Worksheet`; summary `On · set in worksheet` for enabled-without-rate; client check passes `{ blankRateAllowed }`)
- Modify: `src/lib/services/commission-settings-service.ts:75-93` (blank → `null`; `validateCommissionTerms(input, { blankRateAllowed: paymentTrialEnabled() })`)

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** `npx tsc --noEmit` clean; `domain.check.ts` PASS.
- [ ] **Step 3:** See it on 3002 (restart `npm run trial:dev`): a trial Project → Commission ticked, box empty, Loyalty off → Save → summary reads `On · set in worksheet`; untick hides the box.
- [ ] **Step 4:** Commit `Project commission: a box shows only when ticked; ticked and empty is set in the worksheet`.

### Task 5: End to end on the trial DB

**Files:**
- Modify: `prisma/payment-trial.check.ts` (new block before the final purge)

- [ ] **Step 1: Check block**
  - New project `${TAG}-NR`; `createCommissionVersion` as MD with Commission ticked and no rate, Loyalty off, Royalty off → status `ACTIVE`.
  - `makeBooking(nr.id, member.personId, 90)` → its current DIRECT line: `assert.equal(line.percent, null)`; `ruleVersion` matches `/MD@25$/`.
  - `listProjectCommission(nr.id)` row for it: `percent === null`, `amount === null`.
  - `payWorksheetCommission(...)` on it → rejects `/Set the commission amount first/`.
  - Purge `${TAG}-NR` with the rest.
- [ ] **Step 2:** Run the trial check → PASS (needs Tasks 1–4).
- [ ] **Step 3:** Commit `Trial check: a blank-rate Project's Booking gets a Set-by-MD line the worksheet prices`.

### Hand-off (not code)
- Owner on Render: `PERCENTAGE_PAYMENT_TRIAL_ENABLED=true`, `PAYMENT_CALCULATOR_ORIGIN=https://crm.3pre.club`; MD registers the worksheet passkey. Push to main only when the owner says.
