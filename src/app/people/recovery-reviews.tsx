"use client";

// Recovery circumvention reviews — Change Pack §55, §65 NT08. Each decision
// takes a compulsory note and is audited. Shown on the reviewed person's own
// Member and Customer pages (the /rewards page was removed, 11 Nov 2026).

import React from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Modal, ModalError } from "@/components/ui/modal";
import { decideCircumventionAction, type ActionResult } from "./review-actions";
import { RemarkSelect } from "@/components/ui/remark-select";

export type ReviewRow = {
  id: string;
  person: string;
  personId: string;
  benefit: string;
  detail: string;
  status: string;
  decided: string | null;
};

/** The owner's words (14 Oct 2026): Approve releases, Reject keeps it held. */
const STATUS_LABEL: Record<string, string> = { PENDING_REVIEW: "pending", CLEARED: "approved", RESTRICTED: "rejected" };

const newKey = () => `rev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
const TH = "px-2 py-1.5 text-left font-medium text-muted-foreground";
const TD = "px-2 py-1.5";

export function Reviews({ rows, role }: { rows: ReviewRow[]; role: string }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState<ActionResult | null>(null);
  const [deciding, setDeciding] = React.useState<{ row: ReviewRow; yes: boolean } | null>(null);

  const canDecide = (row: ReviewRow) => (role === "ACCOUNTS" || role === "MD") && row.status === "PENDING_REVIEW";

  return (
    // The refusal shows inside the open dialog; behind it, nobody saw it.
    <ModalError.Provider value={notice && !notice.ok ? notice.error : null}>
    <div className="space-y-2 p-2">
      {notice && <p className={`text-xs ${notice.ok ? "text-emerald-700" : "text-red-700"}`}>{notice.ok ? notice.message : notice.error}</p>}
      <table className="phone-list w-full min-w-[44rem] text-xs">
        <thead className="border-b border-border/50">
          <tr>
            <th className={TH}>Review</th>
            <th className={TH}>Person</th>
            <th className={TH}>Benefit / link</th>
            <th className={TH}>Status</th>
            <th className={TH} />
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td className={`${TD} text-muted-foreground`} colSpan={5}>
                No Check Recovery Link reviews.
              </td>
            </tr>
          )}
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-border/30">
              <td className={TD}>Check Recovery Link</td>
              <td className={TD}>
                <a className="text-primary hover:underline" href={`/people/${r.personId}`}>
                  {r.person}
                </a>
              </td>
              <td className={TD}>
                {r.benefit}
                <span className="block text-[11px] text-muted-foreground">{r.detail}</span>
              </td>
              <td className={`${TD} at-end at-top`}>
                <Badge
                  variant={
                    r.status.startsWith("PENDING")
                      ? "warning"
                      : r.status === "CLEARED"
                        ? "success"
                        : "destructive"
                  }
                >
                  {STATUS_LABEL[r.status] ?? r.status.replaceAll("_", " ").toLowerCase()}
                </Badge>
                {r.decided && <span className="block text-[11px] text-muted-foreground">{r.decided}</span>}
              </td>
              <td className={`${TD} at-full whitespace-nowrap text-right`}>
                {canDecide(r) && (
                  <span className="flex justify-end gap-1">
                    <Button size="sm" onClick={() => setDeciding({ row: r, yes: true })}>
                      Approve
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setDeciding({ row: r, yes: false })}>
                      Reject
                    </Button>
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {deciding && (
        <Modal
          title={`${deciding.yes ? "Approve" : "Reject"} — ${deciding.row.person}`}
          description="Approve releases the benefit. Reject keeps this Person's benefits held while the linked Recovery is pending. Nobody is denied automatically."
          onClose={() => setDeciding(null)}
        >
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const note = String(new FormData(e.currentTarget).get("note") ?? "");
              setBusy(true);
              const { row, yes } = deciding;
              const result = await decideCircumventionAction(row.id, yes, note, newKey());
              setBusy(false);
              setNotice(result);
              if (result.ok) {
                setDeciding(null);
                router.refresh();
              }
            }}
          >
            <Field label="Reason — compulsory, kept in the audit">
              <RemarkSelect presets="recoveryLinkCheck" name="note" required kind={deciding.yes ? "Approved" : "Rejected"} />
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setDeciding(null)}>
                Back
              </Button>
              <Button type="submit" size="sm" disabled={busy}>
                {busy ? "Saving…" : "Confirm"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
    </ModalError.Provider>
  );
}
