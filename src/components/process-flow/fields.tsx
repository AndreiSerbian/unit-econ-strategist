import { memo, useEffect, useState, useId } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Numeric field: empty means "missing" (null), never 0. Commits on blur/Enter to keep mobile focus stable. */
export const NumField = memo(function NumField({ label, value, onCommit, hint, disabled, suffix }: {
  label: string; value: number | null | undefined; onCommit: (v: number | null) => void; hint?: string; disabled?: boolean; suffix?: string;
}) {
  const id = useId();
  const [s, setS] = useState(value == null ? "" : String(value));
  useEffect(() => { setS(value == null ? "" : String(value)); }, [value]);
  const commit = () => {
    const t = s.trim().replace(",", ".");
    const v = t === "" ? null : Number(t);
    if (v !== null && !Number.isFinite(v)) { setS(value == null ? "" : String(value)); return; }
    if (v !== (value ?? null)) onCommit(v);
  };
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs">{label}{suffix ? `, ${suffix}` : ""}</Label>
      <Input id={id} inputMode="decimal" value={s} disabled={disabled} onChange={(e) => setS(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} className="h-8" />
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
});

export const TextField = memo(function TextField({ label, value, onCommit }: { label: string; value: string; onCommit: (v: string) => void }) {
  const id = useId();
  const [s, setS] = useState(value);
  useEffect(() => setS(value), [value]);
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs">{label}</Label>
      <Input id={id} value={s} onChange={(e) => setS(e.target.value)} onBlur={() => s !== value && onCommit(s)}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} className="h-8" />
    </div>
  );
});
