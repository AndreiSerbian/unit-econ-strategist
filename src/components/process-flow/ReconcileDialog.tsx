import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { AlertTriangle } from "lucide-react";
import type { OutputCostResult, GraphCostResult } from "@/lib/process-flow/types";

export interface ReconcileTarget {
  productId: string; productName: string; outputNodeId: string;
  existingCost: number; existingLogistics: number;
  out: OutputCostResult; graphCosts: GraphCostResult;
}

interface Props {
  tr: (k: string, v?: Record<string, string | number>) => string;
  fmt: (n: number) => string;
  target: ReconcileTarget | null;
  nameOf: (id: string) => string;
  busy: boolean;
  onClose: () => void;
  onApprove: (opts: { replaceLogistics: boolean }) => void;
}

export function ReconcileDialog({ tr, fmt, target, nameOf, busy, onClose, onApprove }: Props) {
  const [replaceLogistics, setReplaceLogistics] = useState(false);
  if (!target) return null;
  const o = target.out;
  const processCogs = o.perUnit.variableCogs;
  const delta = processCogs - target.existingCost;
  const canLogistics = o.perUnit.variableOpex > 0;
  const blocking = o.status !== "ok";
  const duplicates: string[] = [];
  if (canLogistics && target.existingLogistics > 0 && !replaceLogistics) duplicates.push(`${tr("class.opex")}: ${fmt(o.perUnit.variableOpex)} / ${tr("replaceLogistics")}: ${fmt(target.existingLogistics)}`);
  const row = (l: string, v: string, cls = "") => <div className={`flex justify-between gap-3 ${cls}`}><span className="text-muted-foreground">{l}</span><span className="tabular-nums">{v}</span></div>;

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{tr("reconcileTitle")} — {target.productName}</DialogTitle>
          <DialogDescription>{tr("fixedNote")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="rounded-md border p-2">
            {row(tr("existingCost"), fmt(target.existingCost))}
            {row(tr("processCost"), fmt(processCogs))}
            {row(tr("difference"), `${delta > 0 ? "+" : ""}${fmt(delta)}`, "font-semibold")}
          </div>
          <div>
            <div className="mb-1 font-medium">{tr("replacedComponents")}</div>
            <div className="flex items-center gap-2"><Checkbox checked disabled id="rc-cost" /><Label htmlFor="rc-cost">{tr("replaceCost")}: {fmt(processCogs)}</Label></div>
            {canLogistics && (
              <div className="mt-1 flex items-center gap-2"><Checkbox id="rc-log" checked={replaceLogistics} onCheckedChange={(v) => setReplaceLogistics(!!v)} />
                <Label htmlFor="rc-log">{tr("replaceLogistics")}: {fmt(target.existingLogistics)} → {fmt(o.perUnit.variableOpex)}</Label></div>
            )}
          </div>
          <div>
            <div className="mb-1 font-medium">{tr("keptComponents")}</div>
            <ul className="list-disc pl-5 text-xs text-muted-foreground">
              {!replaceLogistics && <li>{tr("replaceLogistics")}: {fmt(target.existingLogistics)}</li>}
              {o.perUnit.acquisition > 0 && <li>{tr("class.acquisition")}: {fmt(o.perUnit.acquisition)}</li>}
              {(o.perUnit.fixedCogs + o.perUnit.fixedOpex) > 0 && <li>{tr("beh.fixed")}: {fmt(o.perUnit.fixedCogs + o.perUnit.fixedOpex)}</li>}
            </ul>
          </div>
          <div>
            <div className="mb-1 font-medium">{tr("covered")}</div>
            <ul className="text-xs">{Object.entries(o.sources).map(([id, v]) => <li key={id} className="flex justify-between"><span>{nameOf(id)}</span><span className="tabular-nums">{fmt(v)}</span></li>)}</ul>
          </div>
          {target.graphCosts.unallocated.length > 0 && (
            <div><div className="mb-1 font-medium">{tr("unallocated")}</div>
              <ul className="text-xs">{target.graphCosts.unallocated.map((u) => <li key={u.nodeId}>{nameOf(u.nodeId)}: {fmt(u.amount)} ({u.pctUnallocated}%)</li>)}</ul></div>
          )}
          {(o.missing.length > 0 || o.warnings.length > 0) && (
            <div><div className="mb-1 font-medium">{tr("missing")}</div>
              <ul className="text-xs">{[...o.missing, ...o.warnings].map((m, i) => <li key={i} className="flex gap-1"><AlertTriangle className="mt-0.5 h-3 w-3 text-warning" />{tr(`issue.${m.code}`, m.params)}{m.nodeId ? ` — ${nameOf(m.nodeId)}` : ""}</li>)}</ul></div>
          )}
          {duplicates.length > 0 && (
            <div><div className="mb-1 font-medium">{tr("duplicates")}</div><ul className="text-xs text-warning">{duplicates.map((d) => <li key={d}>{d}</li>)}</ul></div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{tr("cancel")}</Button>
          <Button onClick={() => onApprove({ replaceLogistics })} disabled={blocking || busy}>{blocking ? tr("cannotActivate") : tr("approve")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
