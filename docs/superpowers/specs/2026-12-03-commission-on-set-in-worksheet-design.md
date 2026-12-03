# Commission ON without a rate — set in the Payment Worksheet (3 Dec 2026)

Builds on `2026-11-30-worksheet-commission-design.md` (worksheet ₹ CM, MD-only pay).

## Why
The owner wants to switch commission on per Project and decide each booked Plot's commission in the
Payment Worksheet, without fixing a rate up front — on the live CRM.

## What the owner asked (3 Dec)
- Project → Commission and Rewards: a tick per benefit; **the box shows only when ticked**.
- Ticked with the box **left empty still saves**.
- That commission is then **managed from the Payment Worksheet**.
- It applies **only to booked Plots**.
- **Live**, not only the trial. Approach **A** (an empty rate means "set by MD"), not a hidden 0%.

## Goals
1. Commission %, Loyalty Points % and Royalty points per purchase: tick OFF hides the box (today it
   shows "Disabled"); tick ON shows it.
2. Commission and Loyalty Points: ticked + empty saves. Meaning: **Set in Payment Worksheet**.
   Ticked + a % works as today (that % is the worksheet's default; the MD may change it).
3. A Booking frozen on such a version gets its Direct / Loyalty lines with **no %**. In the
   worksheet's Total amt & CM table their CM box starts empty; the MD types ₹ or % and uses the
   one button as today (save / Pay / Pay Early / 0 removes).
4. Only booked Plots: lines exist only on Bookings, created when a Booking is approved (as today).
   Available / Hold Plots never show a CM.

## Non-goals
- Royalty from the worksheet (it is points, not rupees): ticked Royalty still needs a number.
- Changing Bookings already frozen on older versions.
- Staff paying sale commission (stays MD-only in the worksheet, 30 Nov rule).

## Anti-goals
- A 0% commission line anywhere.
- A line with no amount being payable.
- Staff screens showing a made-up %.

## Constraints
- **Live switch (owner's action):** the worksheet is behind `PERCENTAGE_PAYMENT_TRIAL_ENABLED` and
  `PAYMENT_CALCULATOR_ORIGIN`; on 3 Dec live returned "That page does not exist" for
  `/payment-calculator`. The owner sets on Render: `PERCENTAGE_PAYMENT_TRIAL_ENABLED=true`,
  `PAYMENT_CALCULATOR_ORIGIN=https://crm.3pre.club`, then registers the MD worksheet passkey. This
  also turns on the trial's other rules on live (staff read payments in %, private receipts, sale
  commission paid only in the worksheet) — the owner chose live knowing this.
- **Ticked + empty is allowed only while the worksheet is on** (`paymentTrialEnabled()`); with it
  off the old "needs a rate" message stays, so no line is made that nobody can price. *(my call)*
- **Migration:** `CommissionRecord.percent` becomes nullable. Applied to the trial DB to test; live
  gets it from Render's `migrate deploy` on push. Never a shadow DB or a manual run on Supabase.
- `ProjectCommissionVersion` already stores `directEnabled` / `loyaltyEnabled` with nullable
  percents — no migration there.

## Approaches
- **A — empty rate = "set by MD" (picked by owner).** Nullable % on the line; every reader learns
  "no %". Clear meaning, ~10 files touched, one migration.
- B — store 0% as a sentinel. No migration, but 0% means "no commission" in today's rules, a ₹0
  line risks being treated as payable or paid, and reports would show 0%. Rejected.

## How (decided)
1. **Validation** (`validateCommissionTerms`): Disabled → no value (as today). Enabled + value →
   today's checks (> 0, ≤ max, 4 dp). Enabled + empty → allowed when the worksheet is on.
   Loyalty exception (Loyalty ≥ Direct) is only checked when both have a %. *(my call)*
2. **Frozen terms:** `FrozenTerms` carries `directEnabled` / `loyaltyEnabled` beside the percents;
   `termsOf` fills them. `generateCommission` makes the Direct / Loyalty component when enabled,
   with `percent: null` when no rate. `ruleVersion` reads e.g. `DIRECT/THIRD_PARTY/V3/MD@25`.
3. **Line:** `CommissionRecord.percent Decimal?`. Every reader handles null: labels and history read
   **"Set by MD"** instead of `x.xx%`; reassessment treats null = null as unchanged.
4. **Worksheet:** a line's `percent` may be null → CM box empty, no default (also in % mode). The
   server refuses to pay a line with no saved ₹ amount.
5. **Staff pages** (Booking, Member, Customer, reports): a null % reads "Set by MD"; no Pay buttons.
6. **Project form:** the box renders only when ticked; Commission / Loyalty empty-box placeholder
   "Set in Payment Worksheet"; the Active summary reads "On · set in worksheet" for a ticked benefit
   with no rate (today it would say "Disabled").
7. **Checks:** domain — empty allowed only with the worksheet on; generator makes null-% lines;
   paying a null-% line without an amount is refused. Trial DB suites run with `.env.payment-trial`.

## Left to the builder
File-by-file wiring; exact wording beyond the labels above; the general `/calculator` page shows a
ticked-but-empty benefit as "Set by MD" rather than a figure.

## Known effects
- Existing live Projects keep their rates; nothing changes until the MD edits a Project.
- Turning the worksheet on live changes staff screens as listed under Constraints.

## Addendum (3 Dec, owner picked A): earlier Bookings get commission from the worksheet
Live SECTOR 7 & 13: BKG0005/7/8/9 froze V1 (Commission Disabled) on 23 Nov; V2 (Commission on, no
rate) came on 3 Dec, so they have no line and the worksheet showed "—". Owner chose to let the
worksheet start their commission:
- A booked Plot (Booking BOOKED / PAYMENT_COMPLETED / DELIVERED) with **no current Direct or Loyalty
  line**, whose Project's **Active** version has Commission or Loyalty on, shows a CM box in Total amt & CM.
- When the MD saves a non-zero CM there, one transaction re-freezes that Booking to the Active version
  (audit `COMMISSION_TERMS_REFROZEN`, before/after version), generates its lines as at approval, and
  saves the CM on the new line (Direct first). No line generated → refused, nothing changes.
- Bookings that already have a line are never re-frozen. The old freeze rule (v2.1 §16) is broken
  only here, by the owner's decision.
