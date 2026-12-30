"use client";

// Payment & Instalments — confidential payment trial (revised brief §4.1).
// With the trial on it takes the place of the Payment Schedule and Received
// Payment Details boxes. Percentages only, for everyone: there is no rupee
// figure anywhere on it.
//
// Owner, 2 Dec 2026: one green bar for where the payment stands, then the
// instalment table (Instalment · Due date · Due amount · Paid · Date · Balance ·
// Status). The three summary tiles, the "% of the full plot price" note and the
// Payments received list were removed.

import React from "react";
import { Wallet } from "lucide-react";
import { Section } from "@/components/record-section";
import { Badge } from "@/components/ui/badge";
import { formatIst } from "@/lib/tasks";
import { instalmentRows, duePct, paidPct, paymentSummary, TOTAL_UNITS } from "@/lib/domain/payment-percent";
import type { BookingDetail } from "./actions";

const TH = "px-2 pb-2 text-center text-[11px] font-medium uppercase tracking-wide text-muted-foreground";
const TD = "px-2 py-2.5 text-center align-middle tabular-nums";

const day = (d: string) => formatIst(`${d}T00:00:00+05:30`);

/** The green bar: how much of the full price is paid. */
export function PaymentProgress({ units }: { units: bigint }) {
  // Width only; the exact figures are printed above it.
  const width = Number((units * 10000n) / TOTAL_UNITS) / 100;
  return (
    <div className="h-2 overflow-hidden rounded-full bg-border" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={width} aria-label="Paid so far">
      <div className="h-full rounded-full bg-emerald-500" style={{ width: `${width}%` }} />
    </div>
  );
}

export function PaymentInstalmentsPanel({
  status,
  received,
  detail,
}: {
  bookingId: string;
  status: string;
  /** Booking.paymentReceivedPercent as stored — the verified total. */
  received: string;
  detail: BookingDetail;
}) {
  const live = detail.scheduleVersions.find((s) => s.status === "ACTIVE");
  const rows = live ? instalmentRows(live.instalments) : [];
  const summary = paymentSummary(rows, received);
  const receivedOn = new Map(live?.instalments.map((i) => [i.seq, i.receivedOn]) ?? []);

  return (
    <Section title="Payment & Instalments" icon={<Wallet className="h-3.5 w-3.5" />}>
      <div className="space-y-4">
        <div>
          <div className="mb-1.5 flex items-baseline justify-between text-xs tabular-nums">
            <span>
              Paid <strong className="ml-1 text-2xl font-semibold leading-none text-emerald-700">{paidPct(summary.received)}</strong>
            </span>
            <span>
              Balance <strong className="ml-1 text-base font-semibold leading-none">{duePct(summary.outstanding)}</strong>
            </span>
          </div>
          <PaymentProgress units={summary.received} />
        </div>

        {!live ? (
          <p className="text-xs text-muted-foreground">
            No payment plan yet.
            {status === "REQUEST_PENDING" ? " It starts once the booking is approved." : ""}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="phone-list w-full text-sm">
              <thead className="border-b border-border/60">
                <tr>
                  <th className={TH}>Instalment</th>
                  <th className={TH}>Due date</th>
                  <th className={TH}>Due amount</th>
                  <th className={TH}>Paid</th>
                  <th className={TH}>Date</th>
                  <th className={TH}>Balance</th>
                  <th className={TH}>Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {rows.map((r) => {
                  const last = receivedOn.get(r.seq);
                  return (
                    <tr key={r.seq}>
                      <td className={`${TD} font-semibold`} data-label="Instalment">{r.seq}</td>
                      <td className={TD} data-label="Due date">{day(r.dueDay)}</td>
                      <td className={`${TD} at-end`} data-label="Due amount">{paidPct(r.target)}</td>
                      <td className={TD} data-label="Paid">{paidPct(r.received)}</td>
                      {/* The day the last payment reached this instalment. */}
                      <td className={`${TD} ${last ? "at-end" : "at-none"}`} data-label="Date">{last ? formatIst(last) : "—"}</td>
                      <td className={`${TD} ${r.pending > 0n ? "font-semibold" : ""}`} data-label="Balance">{duePct(r.pending)}</td>
                      {/* Owner, 2 Dec 2026: one word — Paid, or Pending (Late once its due date has passed). */}
                      <td className={`${TD} at-end at-top`}>
                        {r.payment === "COMPLETE" ? (
                          <Badge variant="success">Paid</Badge>
                        ) : r.due === "OVERDUE" ? (
                          <Badge variant="destructive">Late</Badge>
                        ) : (
                          <Badge variant="warning">Pending</Badge>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Section>
  );
}
