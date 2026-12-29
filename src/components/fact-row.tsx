/**
 * The label is the question and the value is the answer, so the answer is what
 * carries the weight: a mobile number, an Aadhaar, an account. `hint` is for
 * what qualifies the answer rather than being it — a verification state — and
 * stays quiet underneath. Shared, because the protected values render the same
 * row from the client once they are revealed.
 */
export function Row({
  label,
  value,
  hint,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
}) {
  return (
    // One height for every row, whether or not it carries a hint. A card of
    // three hinted rows and two plain ones used to step up and down the page,
    // and two cards side by side lined up on nothing.
    <div className="flex min-h-[3.25rem] max-md:min-h-[2.75rem] items-center justify-between gap-4 border-b border-border/50 py-2 last:border-0">
      <span className="shrink-0 text-xs text-muted-foreground">{label}</span>
      {/* A value with no spaces (ALT/GV/2026/021) breaks inside a narrow card
          rather than running out of it. */}
      <span className="min-w-0 text-right">
        <span className="block text-sm font-semibold text-foreground [overflow-wrap:anywhere]">{value}</span>
        {hint && <span className="block text-[11px] text-muted-foreground">{hint}</span>}
      </span>
    </div>
  );
}
