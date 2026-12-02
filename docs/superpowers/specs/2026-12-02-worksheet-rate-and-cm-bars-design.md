# Worksheet "Total amt & CM" — one rate per sq ft, one CM %

**Date:** 2 Dec 2026 · **Asked by:** owner · **Status:** approved in conversation ("approve")

## Why

The MD prices many plots at once. Typing each plot's total and CM by hand is slow; the plot's
sq ft and PLC are already in the CRM.

## What the owner decided

- **AMT ☑ SQFT** opens one box in the heading: **rate per sq ft (₹)**. Every row of the table
  fills with **sq ft × rate + the booking's PLC %** (PLC included — owner chose B), to the paisa.
- **CM ☑ %** opens one box in the heading: **one %**. Every row's CM becomes that % of its Amt.
- Rows stay editable after a fill; changing the rate or % refills the rows still in the table.
  Unticking keeps what is filled.
- **Only the row whose RECORD is pressed is saved.** No "record all"; the bars save nothing.
  A recorded plot leaves the table, as today, so a later refill never touches it.
- Under each Amt, a small line shows the base: "1,200 sq ft · PLC 5%" (my call; drop if unwanted).

## Constraints

- Rupees stay private: rate × sq ft is worked out in the browser; the rate and the total are never
  sent or saved (`docs/Payment_Calculator_Design.md:19`). RECORD sends what it sends today: points
  through the S.F., and the CM in rupees.
- Exact money: BigInt paise, half-up to the paisa.

## Approaches

One sensible way: send each booking's plot sq ft and frozen PLC % with the MD-only worksheet page
and compute in the browser. Computing on the server was rejected: the rate and totals would reach
the server, against the worksheet's privacy design.

## Design

- `totalFromRate(areaSqFt, rate, plcPercent): string | null` in `src/lib/domain/payment-percent.ts`
  → the Amt as the box types it ("25,20,000.00"); null for an unreadable or zero rate.
  1,200 × ₹2,000 + 5% = 25,20,000.00.
- `src/app/payment-calculator/page.tsx`: each booking option gains `areaSqFt` (plot) and
  `plcPercent` (the booking's frozen PLC snapshot total, "0" when none).
- `payment-calculator-client.tsx`: `sqftOn` + `rate`, and `cmBar` beside today's `cmPercent`;
  typing in a bar writes every row of `newPlots`' setup (`total` / `cm`); the hint line shows
  under Amt while SQFT is on.

## Left to the builder

Box widths in the heading; hint wording.

## Amendment — 2 Dec 2026 (owner, after trying it)

- The CM box in the heading takes the %, and **every row shows the CM in rupees** (that % of the row's Amt);
  per-row % entry is gone. A new rate, or a typed Amt, recomputes that row's CM while the % is set.
- Both heading boxes sit **beside** their tick, not below it.
- The "1,350 sq ft · PLC 0%" line under each Amt is **removed**.
