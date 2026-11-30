# Worksheet commission — MD sets and pays sale commission per plot, in rupees

Date: 30 Nov 2026 · Status: draft for owner approval · Applies only while `PERCENTAGE_PAYMENT_TRIAL_ENABLED` is on.

## Intent

The owner: "har plot ka commission alag ho sakta hai, MD yahan se manage kare" — every plot's commission can differ, and the MD manages all sale commission from the private Payment worksheet. Commission is agreed per plot in rupees, and only the MD knows plot prices (the trial keeps prices out of staff hands), so the worksheet is the one place where a rupee commission can be set and paid.

## Goals

- For every current sale commission record on a booking — **Direct** (selling Member) and **Loyalty** (closing or repeat-purchase Customer) — the MD enters the commission amount in ₹ in the worksheet.
- The MD marks each record **Paid** (or **Paid Early** with a reason) from the worksheet, with the paid date and the bank Payment Reference No.
- The ₹ amount is stored on the server **encrypted only**, the way plot points are (`CalculatorPriceBasis.tokenCipher`), and is decrypted only for the MD in an unlocked worksheet.
- Staff (Accounts, CRM, and everyone else) see a sale commission's **status only** (Not paid / Ready / On hold / Paid / Paid Early …), never its % or ₹.

## Non-goals

- Buying Commission on Buyback / Resale — unchanged.
- Changing a commission after it is paid, adjustments and Recovery amounts — flows stay as they are (status-based); any rupee reconciliation stays in the MD's private ledger.
- Partial payouts — one record is paid once, in full.
- Project commission settings (rates, enable/disable) and eligibility rules (25% / 100% milestones, holds, Recovery block) — unchanged.
- No S.F. on commission (owner, 30 Nov 2026).
- With the trial flag off, nothing changes anywhere.

## Anti-goals (failure even if it "works")

- A rupee commission readable by anyone but the MD, or written unencrypted into a log, audit row, booking/commission event, notification, task title or report.
- MD's rupee amount lost when a beneficiary is corrected and the record is superseded.
- Two places to pay sale commission (worksheet and Bookings/Member pages) while the flag is on.

## Constraints

- Every new server call is MD-only and requires the unlocked worksheet (`mdOnly()` in `src/app/payment-calculator/actions.ts`).
- Paying goes through the existing `markCommissionPaid` (`src/lib/services/commission-service.ts`): it already enforces holds, the Recovery block, record supersession, not-future dates, unique references, and treats an MD's Paid Early with remarks as its own approval.
- Reuse `encryptSensitive` / `decryptSensitive` (`src/lib/security/identity.ts`) and `parseRupees` (`src/lib/domain/payment-percent.ts`).
- Reasons and references pass the existing `monetaryText` guard (no rupee figure in free text).
- The new migration is applied to the local trial database first; Supabase is never used as a shadow database; `migrate status` only against the real DB.
- `CommissionRecord.percent` and the commission engine are not changed.

## Approaches considered

| Question | Options | Picked (owner) | Why |
|---|---|---|---|
| Unit of the per-plot commission | % per plot · ₹ converted to % via S.F. · ₹ stored encrypted | **₹ stored encrypted** | Commission is paid in rupees; MD must see the exact amount when paying. Owner ruled out S.F. on commission, and without S.F. a ₹ cannot be turned into a % of a price that is only stored in points. |
| Who marks it paid | Accounts on the Bookings page · MD in the worksheet | **MD in the worksheet** | Only the MD knows the rupee amount. |
| Which commission | Direct only · Direct and Loyalty | **Both** | All sale commission payouts in one place. |

Trade-off accepted by the owner: this is the first rupee figure the trial stores on the server (encrypted), and staff lose sight of commission percentages while the flag is on.

## Design

### Data

New table `CommissionPayoutBasis`:

| Field | Notes |
|---|---|
| `bookingId` | FK Booking |
| `type` | `CommissionType` (DIRECT / LOYALTY only; BUYING never stored) |
| `beneficiaryRole` | `BeneficiaryRole` |
| `amountCipher` | `encryptSensitive("50000.00")` — rupees, 2 decimals |
| `setByRef`, `setAt` | who and when |

Unique on (`bookingId`, `type`, `beneficiaryRole`). Keyed by the booking's commission slot, not the record id, so a superseded record's successor (beneficiary correction) keeps the MD's amount. Migration `<timestamp>_commission_payout_basis`, no backfill.

### Server (MD-only, `src/app/payment-calculator/actions.ts`)

- **Load:** for the selected project, every booking with current (`isCurrent`) sale commission records whose payment is not CANCELLED: plot number, beneficiary name and role, type, eligibility, hold reason, payment state, paid date, reference, and the decrypted ₹ (or null when not set). One call per project, like `loadCalculatorBookingsAction`.
- **Save amount** `(recordId, amount)`: `parseRupees`; the record must be current, on a booking, type DIRECT or LOYALTY, payment NOT_PAID; upsert the basis for its slot. Write a `CommissionEvent` `COMMISSION_AMOUNT_SET` and an audit row **without the amount**.
- **Pay** `(recordId, paidOn, reference, early, reason)`: refuse unless the slot has an amount; `monetaryText` guard on reference and reason; call `markCommissionPaid` with the MD actor (`early` + reason for Paid Early). Its own checks decide holds and eligibility.

### Worksheet (third table, below "New plot price (one time)")

```
Commission (Project A)
Plot | Kisko             | Status              | Commission (₹)   | Paid on | Reference No. | Pay
108  | Ramesh · Direct   | Ready               | [50,000] [Save]  | [date]  | [UTR]         | [Pay]
108  | Aarav · Loyalty   | Waiting: 100% paid  | [20,000] [Save]  |   —     |   —           | [Pay early…]
111  | Ramesh · Direct   | Paid 20/11/2026     | 50,000           |   —     | UTR123        |   —
```

- Rows: every current sale commission record of the project's bookings, in plot order, Direct before Loyalty.
- Amount box is a masked rupee input (`PasswordInput` + `formatRupeeTyping`), like Amount in the receipts table; "Not set" until saved. Editable only while Not paid.
- Pay needs a saved amount, a date (today or earlier) and a reference. When the record is not Ready, the button reads **Pay early** and asks for a compulsory reason. When on hold, Pay is disabled and the hold reason shows.
- Paid rows are read-only: amount, date, reference.
- Errors show on a line under the row, as in the other two tables.

### Staff screens while the flag is on

- Bookings "% Commission" section, Member page commission table and payout button, Customer page, reports: show the sale commission **status** only; no %, no ₹.
- No sale-commission Pay / Pay Early / Request Paid Early action outside the worksheet (for anyone, MD included), so there is one place to pay.
- `COMMISSION_PAYMENT` tasks for sale commission go to the MD instead of Accounts.
- Buying Commission screens unchanged.

## Verification

- `prisma/payment-trial.check.ts` (trial DB): amount survives a beneficiary supersede; save refused on a paid record; Pay refused without an amount and on hold; Paid Early needs a reason; no rupee figure in any event, audit or task text; non-MD cannot load or save.
- `npm run check`, `tsc`, build.
- Browser on the trial server (`npm run trial:dev`, port 3002): set, change and pay on sample plots; staff view shows status only.

## Calls made while writing (owner can override)

1. Records whose payment is ACCOUNTS_ADJUSTMENT_REQUIRED show their status and no actions.
2. Changing an amount before payment is allowed and logged (no amount in the log).
3. The commission's Paid date and reference reuse the receipts' rules (not future; reference unique across all payments).
4. MD paying from the Bookings page is also switched off while the flag is on, so the worksheet is the only place.
5. Sale commission % is hidden from reports while the flag is on.

## Left to the builder

Column widths, loader query shape, exact status wording, whether the Paid Early reason is free text (with the `monetaryText` guard) or a short preset list.
