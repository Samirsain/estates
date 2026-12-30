"use client";

// What can be done to one Member, on the Member's own page.
//
// These four used to sit behind an Update menu in the Members list, one per
// row. They are decisions about a Member — their RERA, their commission hold,
// whether they are active at all — and the page that already shows all of that
// is the honest place to make them. The list went back to being a list.

import React from "react";
import { safely } from "@/lib/safely";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Modal, ModalError } from "@/components/ui/modal";
import { useHashOpen } from "@/lib/hash-open";
import { MemberDialog, ReraFields } from "../members-client";
import { InviterDialog } from "./trip-section";
import { correctInviterAction } from "../trip-actions";
import {
  deleteMemberAction,
  setCommissionHoldAction,
  setMemberStatusAction,
  updateMemberReraAction,
  type ActionResult,
} from "../actions";

export type MemberActionsView = {
  /** MemberProfile id — what every action here is addressed to. */
  id: string;
  memberId: string;
  name: string;
  status: string;
  commissionHold: boolean;
  reraStatus: string;
  reraNumber: string | null;
  reraExpiryDate: string | null;
  reraNotApplicableReason: string | null;
  /** The inviter's Member ID now; null for 3% Club. */
  invitedByMemberId: string | null;
};

type Dialog =
  | { kind: "STATUS"; active: boolean }
  | { kind: "HOLD"; hold: boolean }
  | { kind: "RERA" }
  | { kind: "INVITER" }
  | { kind: "DELETE" }
  | null;

export function MemberActions({
  member,
  canActivate,
  canDeactivate,
  canCorrectInviter,
  canDelete,
  deleteBlocker,
  customerIdKept,
}: {
  member: MemberActionsView;
  canActivate: boolean;
  canDeactivate: boolean;
  canCorrectInviter: boolean;
  /** MD alone deletes a Member for good (owner, 30 Dec 2026). */
  canDelete: boolean;
  /** Why Delete is refused (something is on record), or null when they may go. */
  deleteBlocker: string | null;
  /** The same Person's Customer ID, which stays when the Member goes. */
  customerIdKept: string | null;
}) {
  const router = useRouter();
  const [dialog, setDialog] = React.useState<Dialog>(null);
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState<{ ok: boolean; text: string } | null>(null);

  const active = member.status === "ACTIVE";
  // The Payout column's buttons open these by link (#update-rera …).
  useHashOpen("update-rera", () => canActivate && setDialog({ kind: "RERA" }));
  useHashOpen("remove-commission-hold", () => canDeactivate && member.commissionHold && setDialog({ kind: "HOLD", hold: false }));
  useHashOpen("reactivate-member", () => canDeactivate && !active && setDialog({ kind: "STATUS", active: true }));
  // Nothing in the menu is available to a reader, so the trigger is not either.
  if (!canDeactivate && !canActivate && !canCorrectInviter) return null;

  async function run(action: () => Promise<ActionResult>, after = () => router.refresh()) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    const result = await safely(action);
    setBusy(false);
    // A success with nothing to say (Update RERA) prints no line at all.
    setNotice(
      result.ok
        ? result.message
          ? { ok: true, text: result.message }
          : null
        : { ok: false, text: result.error }
    );
    if (result.ok) {
      setDialog(null);
      after();
    }
  }

  return (
    // The refusal shows inside the open dialog; behind it, nobody saw it.
    <ModalError.Provider value={notice && !notice.ok ? notice.text : null}>
    <>
      {/* No line under the button: it grew the header row and moved every
          button in it (owner, 11 Nov 2026). A refusal shows inside the open
          dialog; a success closes it and the page shows the change. */}
      <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="outline" disabled={busy}>
              {busy ? "Working…" : "Update"}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {canActivate && (
              <DropdownMenuItem onSelect={() => setDialog({ kind: "RERA" })}>
                Update RERA
              </DropdownMenuItem>
            )}
            {canCorrectInviter && (
              <DropdownMenuItem onSelect={() => setDialog({ kind: "INVITER" })}>
                Correct inviter
              </DropdownMenuItem>
            )}
            {canDeactivate && (
              <DropdownMenuItem
                onSelect={() => setDialog({ kind: "HOLD", hold: !member.commissionHold })}
              >
                {member.commissionHold ? "Remove Commission Hold" : "Apply Commission Hold"}
              </DropdownMenuItem>
            )}
            {canDeactivate && (
              <DropdownMenuItem
                onSelect={() => setDialog({ kind: "STATUS", active: !active })}
                className={active ? "text-red-700 focus:text-red-700" : ""}
              >
                {active ? "Deactivate Member" : "Reactivate Member"}
              </DropdownMenuItem>
            )}
            {canDelete && (
              <DropdownMenuItem
                onSelect={() => setDialog({ kind: "DELETE" })}
                className="text-red-700 focus:text-red-700"
              >
                Delete Member
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>

      {dialog?.kind === "STATUS" && (
        <MemberDialog
          title={dialog.active ? "Reactivate Member" : "Deactivate Member"}
          presets="memberStatus"
          kind={dialog.active ? "Reactivated" : "Deactivated"}
          row={member}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(f) =>
            run(() => setMemberStatusAction(member.id, dialog.active, String(f.get("reason")), newKey()))
          }
        />
      )}

      {dialog?.kind === "HOLD" && (
        <MemberDialog
          title={dialog.hold ? "Apply Commission Hold" : "Remove Commission Hold"}
          presets="commissionHold"
          kind={dialog.hold ? "Hold" : "Removed"}
          row={member}
          consequence={dialog.hold ? "Every unpaid commission for this Member goes On Hold." : undefined}
          busy={busy}
          onClose={() => setDialog(null)}
          onSubmit={(f) =>
            run(() => setCommissionHoldAction(member.id, dialog.hold, String(f.get("reason")), newKey()))
          }
        />
      )}

      {dialog?.kind === "DELETE" &&
        (deleteBlocker ? (
          <Modal title={`Delete ${member.memberId}?`} onClose={() => setDialog(null)}>
            <p className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-700">
              {deleteBlocker}
              {active && " Use Deactivate Member instead."}
            </p>
            <div className="flex justify-end">
              <Button variant="outline" size="sm" onClick={() => setDialog(null)}>
                Back
              </Button>
            </div>
          </Modal>
        ) : (
          <MemberDialog
            title={`Delete ${member.memberId}?`}
            presets="deleteMember"
            deleteLabel="Delete Member"
            row={member}
            consequence={
              customerIdKept
                ? `Deleted for good. Customer ${customerIdKept} stays.`
                : "Deleted for good, with Aadhaar, PAN and bank details."
            }
            busy={busy}
            onClose={() => setDialog(null)}
            // The page goes with the Member, so back to the list.
            onSubmit={(f) =>
              run(
                () => deleteMemberAction(member.id, String(f.get("reason")), newKey()),
                () => router.replace("/members")
              )
            }
          />
        ))}

      {dialog?.kind === "INVITER" && (
        <InviterDialog
          current={member.invitedByMemberId}
          busy={busy}
          error={notice && !notice.ok ? notice.text : null}
          onClose={() => setDialog(null)}
          onSubmit={(inviterMemberId, reason) =>
            void run(() => correctInviterAction({ memberProfileId: member.id, inviterMemberId, reason }, newKey()))
          }
        />
      )}

      {dialog?.kind === "RERA" && (
        <Modal title={`RERA — ${member.memberId}`} onClose={() => setDialog(null)}>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void run(() =>
                updateMemberReraAction(
                  {
                    memberProfileId: member.id,
                    status: String(f.get("reraStatus")) as "PENDING",
                    reraNumber: String(f.get("reraNumber") ?? ""),
                    expiryDate: String(f.get("reraExpiryDate") ?? ""),
                    notApplicableReason: String(f.get("reraNotApplicableReason") ?? ""),
                  },
                  newKey()
                )
              );
            }}
          >
            <ReraFields row={member} />
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setDialog(null)}>
                Back
              </Button>
              <Button type="submit" size="sm" disabled={busy}>
                {busy ? "Processing…" : "Save"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
    </ModalError.Provider>
  );
}

const newKey = () => globalThis.crypto.randomUUID();
