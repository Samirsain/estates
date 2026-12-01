"use client";

import React from "react";
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";
import { beginCalculatorPasskeyAction, finishCalculatorPasskeyAction } from "./actions";

export function PasskeyForm({ setup, canAdd }: { setup: boolean; canAdd: boolean }) {
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [setupKey, setSetupKey] = React.useState("");
  // Owner, 1 Dec 2026: another person or device registers its own passkey with the setup key.
  const [adding, setAdding] = React.useState(false);
  const register = setup || adding;
  return (
    <form className="mt-4 space-y-3" onSubmit={async (event) => {
      event.preventDefault();
      const key = register ? setupKey : null;
      setSetupKey("");
      setBusy(true);
      setError("");
      try {
        const begin = await beginCalculatorPasskeyAction(key);
        if (!begin.ok) return setError(begin.error);
        const response = begin.kind === "registration"
          ? await startRegistration({ optionsJSON: begin.options })
          : await startAuthentication({ optionsJSON: begin.options });
        if (!(await finishCalculatorPasskeyAction(response))) {
          return setError("Verification failed. Try your registered passkey again.");
        }
        window.location.reload();
      } catch {
        setError("Passkey verification did not complete. Try again.");
      } finally {
        setBusy(false);
      }
    }}>
      {register && (
        <div className="space-y-1">
          <label htmlFor="worksheet-key" className="block text-sm">One-time setup key</label>
          <PasswordInput id="worksheet-key" value={setupKey} onChange={(e) => setSetupKey(e.target.value)}
            autoComplete="off" visibilityLabel="setup key" required maxLength={256} />
        </div>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={busy} className="w-full">
        {busy ? "Waiting for passkey…" : register ? "Register passkey" : "Unlock with passkey"}
      </Button>
      {!setup && canAdd && (
        <button type="button" className="w-full text-center text-sm text-muted-foreground underline"
          onClick={() => { setAdding(!adding); setError(""); setSetupKey(""); }}>
          {adding ? "Back to unlock" : "New device? Register a passkey"}
        </button>
      )}
    </form>
  );
}
