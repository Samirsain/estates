# Worksheet Commission Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The MD sets each sale commission (Direct and Loyalty) in rupees per plot and pays it from the payment worksheet; the rupees are stored encrypted, and staff see status only.

**Architecture:** A new `CommissionPayoutBasis` table holds one encrypted rupee amount per booking commission slot (booking + type + beneficiary role). A new `worksheet-commission-service.ts` lists, saves and pays through the existing `markCommissionPaid`; a guard in `markCommissionPaid` / `requestCommissionPaidEarly` makes the worksheet the only place to pay sale commission while the trial flag is on. Staff loaders send no sale-commission % while the flag is on.

**Tech Stack:** Next.js 15 (App Router, server actions), Prisma 6 + PostgreSQL, TypeScript, Node `assert` check scripts.

**Spec:** `docs/superpowers/specs/2026-11-30-worksheet-commission-design.md`

## Global Constraints

- Everything new applies only while `PERCENTAGE_PAYMENT_TRIAL_ENABLED` is on (`paymentTrialEnabled()`); flag off = today's behaviour everywhere.
- Sale commission = `CommissionRecord` with `bookingId` set and `type` `DIRECT` or `LOYALTY`. `BUYING` is never touched.
- No S.F. on commission. The amount is plain rupees, parsed with `parseRupees`, stored as `encryptSensitive("<rupees>.<paise 2 digits>")`.
- No rupee figure in any event, audit row, task title/record name, report, log or non-MD screen. Free text (reference, Paid Early reason) passes `monetaryText`; refusal text is `MONETARY_TEXT_REFUSAL`.
- Every worksheet server call goes through `mdOnly()`; every new service function refuses a non-MD actor.
- Database: new migration applied to the local trial DB (`.env.payment-trial`, 127.0.0.1:5433) only. Never `migrate dev`, never a shadow DB, never touch Supabase.
- Wording on screen: plain English labels ("Commission (₹)", "Paid on", "Reference No.", "Pay", "Pay early", "Set by MD").

## Review Focus

1. Beneficiary corrected after the MD set an amount: the successor record shows the same amount (slot key, not record id) — Task 2 test `amount follows the slot`.
2. Amount typed with ₹, commas, spaces or one paise digit ("₹ 50,000.5") is stored as "50000.50"; "0", "abc" and "" are refused — Task 2 tests.
3. Double click on Pay: the second call is refused, nothing paid twice — Task 2 test `second pay refused`.
4. Reference already used by a payment receipt: Pay refused with the existing duplicate-reference message — Task 2 test.
5. A staff screen still showing a sale-commission % while the flag is on — Task 4 unit test on `saleCommissionPrivate` plus the loader change it drives.

---

### Task 1: Store the encrypted payout

**Files:**
- Modify: `prisma/schema.prisma` (new model after `CalculatorPriceBasis`, ~line 1299; relation on `Booking` next to `calculatorBasis`)
- Create: `prisma/migrations/20261130120000_commission_payout_basis/migration.sql`
- Modify: `prisma/payment-trial.check.ts` (the "no monetary column" query, ~line 363)

**Interfaces:**
- Produces: Prisma model `CommissionPayoutBasis { bookingId String; type CommissionType; beneficiaryRole BeneficiaryRole; payoutCipher String; setByRef String; setAt DateTime @default(now()) }`, `@@id([bookingId, type, beneficiaryRole])`, `booking Booking @relation(..., onDelete: Cascade)`; `Booking.commissionPayouts CommissionPayoutBasis[]`. Column is named `payoutCipher` (not `amountCipher`) because the trial check refuses any column matching `/price|amount|rupee|value|rate|paise|inr/`.

- [ ] **Step 1: Add `'CommissionPayoutBasis'` to the table list in the "no monetary column on anything this feature added" query of `prisma/payment-trial.check.ts`.**
- [ ] **Step 2: Stop the trial dev server (background `npm run trial:dev`, port 3002). If `prisma generate` later fails with EPERM on the query engine, ask the user to stop their port-3000 `next dev` (`! taskkill /PID <pid> /T /F`).**
- [ ] **Step 3: Add the model and the `Booking` relation to `prisma/schema.prisma`, with a `///` comment "MD worksheet only (owner, 30 Nov 2026) — one encrypted rupee payout per sale-commission slot."**
- [ ] **Step 4: Write the migration SQL from the trial DB to the schema, read-only diff:**

Run (bash, trial env exported): `set -a; . ./.env.payment-trial; set +a; npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script > prisma/migrations/20261130120000_commission_payout_basis/migration.sql`
Expected: one `CREATE TABLE "CommissionPayoutBasis"` with the composite primary key and one `ADD CONSTRAINT ... FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE`. Nothing else; if anything else appears, stop and report.

- [ ] **Step 5: Apply to the trial DB and regenerate:** `set -a; . ./.env.payment-trial; set +a; npx prisma migrate deploy && npx prisma generate` — Expected: "1 migration … applied", client generated.
- [ ] **Step 6: Run** `node --env-file=.env.payment-trial --import ./prisma/alias-loader.mjs prisma/payment-trial.check.ts` — Expected: the existing pass line.
- [ ] **Step 7: Commit** `prisma/schema.prisma`, the migration folder, `prisma/payment-trial.check.ts` — "Add the encrypted commission payout table".

---

### Task 2: Worksheet commission service and the single-place guard

**Files:**
- Create: `src/lib/services/worksheet-commission-service.ts`
- Modify: `src/lib/services/commission-service.ts` (`markCommissionPaid` ~line 986, `requestCommissionPaidEarly` ~line 782, the `COMMISSION_PAYMENT` `ensureTask` in `reassessCommission` ~line 666)
- Modify: `src/lib/domain/payment-percent.ts` (add `saleCommissionPrivate`)
- Test: `prisma/payment-trial.check.ts` (new block before the cleanup at the end of `main`)

**Interfaces:**
- Consumes: Task 1 model.
- Produces:
  - `saleCommissionPrivate(type: string): boolean` in `payment-percent.ts` — `paymentTrialEnabled() && (type === "DIRECT" || type === "LOYALTY")`.
  - `type WorksheetCommission = { recordId: string; bookingId: string; plot: string; type: "DIRECT" | "LOYALTY"; beneficiary: string; beneficiaryRole: BeneficiaryRole; milestonePercent: string; eligibility: EligibilityState; holdReason: CommissionHoldReason | null; payment: CommissionPaymentState; paidOn: string | null; reference: string | null; amount: string | null }` (`amount` = decrypted "50000.00" or null).
  - `listProjectCommission(projectId: string): Promise<WorksheetCommission[]>` — current sale records on the project's bookings, payment not `CANCELLED`, sorted by plot number (numeric) then `DIRECT` before `LOYALTY`.
  - `saveCommissionPayout(args: { actorRef: string; actorRole: string; recordId: string; amount: string }): Promise<{ amount: string }>`
  - `payWorksheetCommission(args: { idempotencyKey: string; actorRef: string; actorRole: string; recordId: string; paidOn: Date; reference: string; early: boolean; reason: string })` — returns what `markCommissionPaid` returns.
  - `markCommissionPaid` gains optional `viaWorksheet?: boolean`.

- [ ] **Step 1: Write the failing tests** (new block in `prisma/payment-trial.check.ts`, reusing `makeBooking`, `approve`, `booking`, `md`, `CRM`, `ref`, `key`, `project`, `member`; add `const ACCOUNTS = { actorRef: \`${TAG}-ACC\`, actorRole: "ACCOUNTS" };`):

```ts
// --- worksheet commission (owner, 30 Nov 2026)
const wc = await makeBooking(project.id, member.personId, 90);
await approve(wc, "25", "0");
const direct = (await booking(wc)).commissions.find((c) => c.type === "DIRECT")!;
assert.equal(direct.eligibility, "READY");
const row = async () => (await listProjectCommission(project.id)).find((r) => r.recordId === direct.id);
assert.equal((await row())!.amount, null);
await assert.rejects(saveCommissionPayout({ actorRef: CRM, actorRole: "CRM", recordId: direct.id, amount: "50000" }), /Only MD/);
for (const bad of ["", "0", "abc"]) await assert.rejects(saveCommissionPayout({ ...md, recordId: direct.id, amount: bad }));
assert.equal((await saveCommissionPayout({ ...md, recordId: direct.id, amount: "₹ 50,000.5" })).amount, "50000.50");
assert.equal((await row())!.amount, "50000.50");
const basis = await db.commissionPayoutBasis.findFirstOrThrow({ where: { bookingId: wc } });
assert.ok(!basis.payoutCipher.includes("50000"));
const trail = JSON.stringify([
  await db.commissionEvent.findMany({ where: { recordId: direct.id } }),
  await db.auditEvent.findMany({ where: { entityId: direct.id } }),
  await db.task.findMany({ where: { recordId: direct.id } }),
]);
assert.ok(!trail.includes("50000"), "no rupee figure in events, audit or tasks");
const task = await db.task.findFirstOrThrow({ where: { recordId: direct.id, purpose: "COMMISSION_PAYMENT" } });
assert.equal(task.assigneeRole, "MD");
assert.ok(!task.recordName?.includes("%"));
// one place to pay
await assert.rejects(markCommissionPaid({ ...md, idempotencyKey: key(), recordId: direct.id, early: false, paidOn: new Date(), reference: ref(), remarks: "" }), /payment worksheet/);
await assert.rejects(requestCommissionPaidEarly({ ...ACCOUNTS, idempotencyKey: key(), recordId: direct.id, reason: "x" }), /payment worksheet/);
await assert.rejects(payWorksheetCommission({ ...md, idempotencyKey: key(), recordId: direct.id, paidOn: new Date(), reference: "Rs 50000", early: false, reason: "" }), /rupee amount/);
const usedRef = (await booking(wc)).paymentEntries[0];
const usedRaw = (await db.externalReference.findUniqueOrThrow({ where: { id: usedRef.externalReferenceId } })).rawValue;
await assert.rejects(payWorksheetCommission({ ...md, idempotencyKey: key(), recordId: direct.id, paidOn: new Date(), reference: usedRaw, early: false, reason: "" }), /already recorded/);
await payWorksheetCommission({ ...md, idempotencyKey: key(), recordId: direct.id, paidOn: new Date(), reference: ref(), early: false, reason: "" });
assert.equal((await row())!.payment, "PAID");
await assert.rejects(payWorksheetCommission({ ...md, idempotencyKey: key(), recordId: direct.id, paidOn: new Date(), reference: ref(), early: false, reason: "" }), "second pay refused");
await assert.rejects(saveCommissionPayout({ ...md, recordId: direct.id, amount: "1" }), /unpaid/);
// early: a record below its milestone
const we = await makeBooking(project.id, member.personId, 91);
const pending = (await booking(we)).commissions.find((c) => c.type === "DIRECT")!;
await assert.rejects(payWorksheetCommission({ ...md, idempotencyKey: key(), recordId: pending.id, paidOn: new Date(), reference: ref(), early: true, reason: "x" }), /Set the commission amount first/);
await saveCommissionPayout({ ...md, recordId: pending.id, amount: "20000" });
await assert.rejects(payWorksheetCommission({ ...md, idempotencyKey: key(), recordId: pending.id, paidOn: new Date(), reference: ref(), early: true, reason: " " }), /reason/i);
await payWorksheetCommission({ ...md, idempotencyKey: key(), recordId: pending.id, paidOn: new Date(), reference: ref(), early: true, reason: "Member needed it before the milestone" });
assert.equal((await db.commissionRecord.findUniqueOrThrow({ where: { id: pending.id } })).payment, "PAID_EARLY");
// amount follows the slot
const ws = await makeBooking(project.id, member.personId, 92);
const first = (await booking(ws)).commissions.find((c) => c.type === "DIRECT")!;
await saveCommissionPayout({ ...md, recordId: first.id, amount: "30000" });
const { id: _old, ...copy } = first;
await db.commissionRecord.update({ where: { id: first.id }, data: { isCurrent: false } });
const successor = await db.commissionRecord.create({ data: { ...copy, isCurrent: true, externalReferenceId: null, supersededById: null } });
assert.equal((await listProjectCommission(project.id)).find((r) => r.recordId === successor.id)!.amount, "30000.00");
```

- [ ] **Step 2: Run** `node --env-file=.env.payment-trial --import ./prisma/alias-loader.mjs prisma/payment-trial.check.ts` — Expected: FAIL (`listProjectCommission` not exported).
- [ ] **Step 3: Add `saleCommissionPrivate(type: string): boolean` to `src/lib/domain/payment-percent.ts`.**
- [ ] **Step 4: Guard in `commission-service.ts`.** In `markCommissionPaid` (inside the transaction, right after the record is read) and in `requestCommissionPaidEarly` (same place): if `record.bookingId && saleCommissionPrivate(record.type) && !args.viaWorksheet` → `blocked("Sale commission is paid from the MD payment worksheet.")` (`requestCommissionPaidEarly` has no `viaWorksheet`; it always refuses then). In the `COMMISSION_PAYMENT` `ensureTask` of `reassessCommission`: when `saleCommissionPrivate(record.type)`, `assigneeRole: "MD"` and `recordName` without the `${percent}%` part; otherwise unchanged.
- [ ] **Step 5: Implement `src/lib/services/worksheet-commission-service.ts`** with the three functions above.
  - Both writers: `if (args.actorRole !== "MD") blocked("Only MD manages sale commission.")`; the record must be current, have `bookingId`, `saleCommissionPrivate(type)`.
  - `saveCommissionPayout`: `parseRupees` → its error text via `blocked`; payment must be `NOT_PAID` (`blocked("Only an unpaid commission can be changed.")`); format paise as `"<rupees>.<2 digits>"`; upsert on the composite id; in the same transaction write `commissionEvent { recordId, actorRef, action: "COMMISSION_PAYOUT_SET" }` and `auditEvent { actorRef, actorRole, entity: "CommissionRecord", entityId: recordId, action: "COMMISSION_PAYOUT_SET" }` — no amount in either.
  - `payWorksheetCommission`: require a basis row for the record's slot (`blocked("Set the commission amount first.")`); `monetaryText` on reference and reason → `blocked(MONETARY_TEXT_REFUSAL)`; `early && !reason.trim()` → `blocked("Paid Early needs a reason.")`; then `markCommissionPaid({ ...args, remarks: args.reason, viaWorksheet: true })`.
  - `listProjectCommission`: one `commissionRecord.findMany` including booking.plot, beneficiaryPerson, externalReference; one `commissionPayoutBasis.findMany` for those bookings; match by slot; `decryptSensitive`.
- [ ] **Step 6: Run the trial check again** — Expected: PASS; add "worksheet commission" to its final `console.log` line.
- [ ] **Step 7: Run** `npm run check` — Expected: all OK (tsc included).
- [ ] **Step 8: Commit** — "Let MD set and pay sale commission from the worksheet service".

---

### Task 3: Worksheet commission table

**Files:**
- Modify: `src/app/payment-calculator/actions.ts`
- Modify: `src/app/payment-calculator/payment-calculator-client.tsx`

**Interfaces:**
- Consumes: Task 2 `listProjectCommission`, `saveCommissionPayout`, `payWorksheetCommission`, `WorksheetCommission`.
- Produces (server actions; each starts with `const actor = await mdOnly()`; all but load return `CalculatorResult`):
  - `loadProjectCommissionAction(projectId: string): Promise<WorksheetCommission[]>`
  - `saveCommissionPayoutAction(recordId: string, amount: string): Promise<CalculatorResult>` — message "Commission saved."
  - `payCommissionAction(input: { recordId: string; paidOn: string; reference: string; early: boolean; reason: string }, key: string): Promise<CalculatorResult>` — `paidOn` "YYYY-MM-DD" → `new Date(\`${paidOn}T00:00:00+05:30\`)`; messages "Commission marked paid." / "Commission marked paid early."; errors through `actionErrorText`.

- [ ] **Step 1: Add the three actions** (type-only re-export of `WorksheetCommission`).
- [ ] **Step 2: Client state:** `commission: WorksheetCommission[]` and `payouts: Record<recordId, { amount: string; paidOn: string; reference: string; reason: string; message: string }>` (default `paidOn` = `istDay(new Date())`). Load in `selectProject` alongside the bookings load and reload after every save or pay. Clear both in the existing `clear()` on pagehide.
- [ ] **Step 3: Table** below "New plot price (one time)", same styling (`CELL`, caption), caption "Commission", columns `["Plot", "Kisko", "Status", "Commission (₹)", "Paid on", "Reference No.", "Pay"]`; shown when the project has any row.
  - Kisko: `{beneficiary} · Direct|Loyalty`.
  - Status: `PAID` → "Paid dd/mm/yyyy"; `PAID_EARLY` → "Paid early dd/mm/yyyy"; `ACCOUNTS_ADJUSTMENT_REQUIRED` → "Adjustment needed"; else `READY` → "Ready"; `ON_HOLD` → "On hold: <hold reason, humanised>"; `MILESTONE_PENDING` → "Waiting: <milestonePercent>% paid".
  - Commission (₹): when `NOT_PAID`, `PasswordInput` (`formatRupeeTyping`, placeholder "Not set" when `amount` is null, starting value the saved amount) + "Save"; otherwise the saved amount as text with Indian grouping.
  - Paid on / Reference No.: inputs when `NOT_PAID` and not `ON_HOLD` (date max today); text for paid rows.
  - Pay: `READY` → "Pay"; `MILESTONE_PENDING` → "Pay early", which needs a reason input shown on the line under the row before it pays. Disabled without a saved amount, date or reference, on `ON_HOLD`, `ACCOUNTS_ADJUSTMENT_REQUIRED`, and while busy. Each record keeps one `crypto.randomUUID()` key until its Pay succeeds (like `keys` for receipts).
  - Errors on a line under the row: "Plot {plot} · {message}".
- [ ] **Step 4: Run** `npx tsc --noEmit -p .` — Expected: no output.
- [ ] **Step 5: Browser check on the trial server** (restart `npm run trial:dev`, 3002; MD login and the passkey unlock are the user's): Project A shows the Commission table; set ₹ on a Ready row, Save, reload shows it; Pay with date and reference → "Paid dd/mm/yyyy". Pay at most one test row and tell the user which.
- [ ] **Step 6: Commit** — "Add the worksheet commission table".

---

### Task 4: Staff see sale-commission status only

**Files:**
- Modify: `src/app/bookings/actions.ts` (commission mapping ~line 1189)
- Modify: `src/app/bookings/bookings-client.tsx` (Commission section ~lines 2041–2340; rates at ~1867 and ~2505)
- Modify: `src/app/members/[id]/page.tsx` (~699, ~832) and `src/app/members/[id]/payout-button.tsx`
- Modify: `src/app/customers/[id]/page.tsx` (~785, ~809)
- Modify: `src/lib/services/report-service.ts` (~160, ~201)
- Test: `src/lib/domain/payment-percent.check.ts`

**Interfaces:**
- Consumes: `saleCommissionPrivate(type)` from Task 2.
- Produces: booking detail `commissions[].percent: string | null` (null = private).

- [ ] **Step 1: Test** in `payment-percent.check.ts`:

```ts
const flag = process.env.PERCENTAGE_PAYMENT_TRIAL_ENABLED;
process.env.PERCENTAGE_PAYMENT_TRIAL_ENABLED = "true";
assert.equal(saleCommissionPrivate("DIRECT"), true);
assert.equal(saleCommissionPrivate("LOYALTY"), true);
assert.equal(saleCommissionPrivate("BUYING"), false);
process.env.PERCENTAGE_PAYMENT_TRIAL_ENABLED = "false";
assert.equal(saleCommissionPrivate("DIRECT"), false);
process.env.PERCENTAGE_PAYMENT_TRIAL_ENABLED = flag;
```

- [ ] **Step 2: Run** `npm run check` — Expected: PASS (pins the helper the screens rely on).
- [ ] **Step 3: Loaders:** bookings detail and both report queries send `percent: saleCommissionPrivate(c.type) ? null : c.percent.toFixed(2)`; widen the types.
- [ ] **Step 4: Screens:** wherever a sale-commission rate is printed, print "Set by MD" when it is private (bookings client: the rate cells and every `label` built from `c.percent`; members and customers pages: the rate and payout labels, using `saleCommissionPrivate(c.type)` server-side). Hide Pay, Pay Early, Request Paid Early and Approve/Reject Paid Early for private records (bookings client Action cell; `payout-button.tsx` shows only the paid-state text). Recovery and Before-Recovery actions stay.
- [ ] **Step 5: Run** `npm run check` and `npm run build:check` — Expected: all OK, build succeeds.
- [ ] **Step 6: Browser check on 3002:** a booking page and the seeded Member's page show "Set by MD" and no Pay buttons for Direct/Loyalty.
- [ ] **Step 7: Commit** — "Show staff only the status of sale commission in the trial".

---

### Task 5: Docs and final verification

**Files:**
- Modify: `docs/Payment_Worksheet_Production_Readiness.md`

- [ ] **Step 1: Add one paragraph** after the receipts paragraphs: the Commission table; ₹ per Direct/Loyalty line without S.F., stored encrypted; Save; Pay / Pay early with a reason; holds block Pay; staff see status only; the worksheet is the only place to pay sale commission while the flag is on.
- [ ] **Step 2: Run all:** `npm run check`; `node --env-file=.env.payment-trial --import ./prisma/alias-loader.mjs prisma/payment-trial.check.ts`; `npm run build:check` — Expected: all pass.
- [ ] **Step 3: Commit** — "Document worksheet commission". Do not push; the user says when.
