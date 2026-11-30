import { useState } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ChevronDown, ChevronUp, Scale } from "lucide-react";
import type { GNode, GraphCostResult, Graph } from "@/lib/process-flow/types";
import { unitEconomics, productBreakEven, inventoryFlow } from "@/lib/process-flow/costEngine";
import { throughputTo } from "@/lib/process-flow/capacity";
import { diff } from "@/lib/process-flow/scenario";
import { OUTPUT_TYPES } from "@/lib/process-flow/nodeCatalog";
import { cn } from "@/lib/utils";

export interface CostSourceInfo { costSource: "existing" | "process"; status: string | null; mapId: string | null; outputNodeId: string | null }

interface Props {
  tr: (k: string, v?: Record<string, string | number>) => string;
  fmt: (n: number) => string;
  graph: Graph;
  scenarioGraph: Graph | null;
  costs: GraphCostResult | null;
  scenarioCosts: GraphCostResult | null;
  selectedOutput: string | null;
  onSelectOutput: (id: string) => void;
  priceOf: (n: GNode) => number | null;
  unitsSoldOf: (n: GNode) => number | null;
  costSourceOf: (n: GNode) => CostSourceInfo | null;
  isDemo: boolean;
  mapId: string;
  onReconcile: (n: GNode) => void;
  onRestore: (n: GNode) => void;
  hasPaymentTiming: boolean;
}

export function FinancialOverview(p: Props) {
  const { tr, fmt } = p;
  const [open, setOpen] = useState(true);
  const outputs = p.graph.nodes.filter((n) => OUTPUT_TYPES.includes(n.nodeType));
  const node = outputs.find((n) => n.id === p.selectedOutput) ?? outputs[0] ?? null;
  const out = node ? p.costs?.outputs[node.id] : null;
  const sOut = node && p.scenarioCosts ? p.scenarioCosts.outputs[node.id] : null;
  const price = node ? p.priceOf(node) : null;
  const ok = out?.status === "ok";
  const ue = ok && price != null ? unitEconomics(price, out!.perUnit) : null;
  const sue = sOut?.status === "ok" && price != null ? unitEconomics(price, sOut.perUnit) : null;
  const sNode = node && p.scenarioGraph ? p.scenarioGraph.nodes.find((x) => x.id === node.id) : null;
  const be = ue ? productBreakEven((sNode ?? node)!.params.fixedCostBoundary, (sue ?? ue).contribution) : null;
  const cap = node ? throughputTo(p.scenarioGraph ?? p.graph, node.id) : null;
  const sold = node ? p.unitsSoldOf(node) : null;
  const produced = node?.params.modeledProduction;
  const inv = ok && produced != null && sold != null && price != null
    ? inventoryFlow({ opening: node!.params.openingInventory ?? 0, produced, sold, unitCost: out!.perUnit.variableCogs + out!.perUnit.fixedCogs, price }) : null;
  const src = node ? p.costSourceOf(node) : null;
  const linkedProduct = node?.entityRef?.kind === "product";

  const cell = (label: string, base: number | null | undefined, scen?: number | null, pct = false, testId?: string) => {
    const d = scen !== undefined ? diff(base ?? null, scen ?? null) : null;
    const f = (v: number) => (pct ? `${v.toFixed(1)}%` : fmt(v));
    return (
      <div className="min-w-[120px] rounded-md border bg-card px-2 py-1.5" data-testid={testId}>
        <div className="truncate text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
        <div className="text-sm font-semibold tabular-nums">{base == null ? "—" : f(base)}{d && scen != null && d.abs !== 0 && <span className="ml-1 text-xs font-normal">→ {f(scen)}</span>}</div>
        {d && d.abs != null && Math.abs(d.abs) > 1e-9 && (
          <div className={cn("text-[10px] tabular-nums", d.abs > 0 ? "text-success" : "text-destructive")}>
            {d.abs > 0 ? "+" : ""}{pct ? `${d.abs.toFixed(1)} p.p.` : fmt(d.abs)}{d.pct != null && !pct ? ` (${d.pct > 0 ? "+" : ""}${d.pct.toFixed(1)}%)` : ""}
          </div>
        )}
      </div>
    );
  };
  // contribution diffs need inverse colour for cost cells — keep simple: costs shown as values only

  return (
    <div className="border-t bg-muted/30">
      <div className="flex flex-wrap items-center gap-2 px-3 py-1.5">
        <button type="button" onClick={() => setOpen(!open)} className="flex items-center gap-1 text-sm font-medium" aria-expanded={open}>
          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}{tr("overview")}
        </button>
        {outputs.length > 0 && (
          <Select value={node?.id ?? ""} onValueChange={p.onSelectOutput}>
            <SelectTrigger className="h-7 w-[200px]" aria-label={tr("product")}><SelectValue placeholder={tr("selectOutput")} /></SelectTrigger>
            <SelectContent>{outputs.map((o) => <SelectItem key={o.id} value={o.id}>{o.label}</SelectItem>)}</SelectContent>
          </Select>
        )}
        {src && <Badge variant={src.costSource === "process" ? "default" : "outline"}>{tr("costSource")}: {tr(`costSource.${src.costSource}`)}{src.costSource === "process" && src.status ? ` · ${tr(`status.${src.status}`)}` : ""}</Badge>}
        {node && linkedProduct && !p.isDemo && (
          <div className="ml-auto flex gap-1">
            <Button size="sm" variant="outline" className="h-7" onClick={() => p.onReconcile(node)} disabled={!ok}><Scale className="mr-1 h-3.5 w-3.5" />{tr("reconcile")}</Button>
            {src?.costSource === "process" && src.mapId === p.mapId && <Button size="sm" variant="ghost" className="h-7" onClick={() => p.onRestore(node)}>{tr("restoreExisting")}</Button>}
          </div>
        )}
      </div>
      {open && (
        <div className="space-y-2 px-3 pb-2">
          {!node && <p className="text-xs text-muted-foreground">{tr("selectOutput")}</p>}
          {node && out && out.status !== "ok" && (
            <p className="text-xs text-destructive">{tr(out.status === "unresolved" ? "unresolved" : "incomplete")}: {out.missing.slice(0, 3).map((m) => tr(`issue.${m.code}`, m.params)).join("; ")}</p>
          )}
          {node && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {cell(price != null && !linkedProduct && p.isDemo ? tr("demoPrice") : tr("revenuePerUnit"), price)}
              {cell(tr("cogsPerUnit"), ok ? out!.perUnit.variableCogs + out!.perUnit.fixedCogs : null, sOut?.status === "ok" ? sOut.perUnit.variableCogs + sOut.perUnit.fixedCogs : p.scenarioCosts ? null : undefined)}
              {cell(tr("variablePerUnit"), ok ? out!.totalVariable : null, sOut?.status === "ok" ? sOut.totalVariable : p.scenarioCosts ? null : undefined)}
              {cell(tr("cmPerUnit"), ue?.contribution, p.scenarioCosts ? sue?.contribution ?? null : undefined, false, "pf-cm")}
              {cell(tr("cmRatio"), ue?.contributionPct, p.scenarioCosts ? sue?.contributionPct ?? null : undefined, true, "pf-cm-ratio")}
              {cell(tr("grossPerUnit"), ue?.grossProfit, p.scenarioCosts ? sue?.grossProfit ?? null : undefined)}
              {cell(tr("grossRatio"), ue?.grossMarginPct, p.scenarioCosts ? sue?.grossMarginPct ?? null : undefined, true)}
              <div className="min-w-[160px] rounded-md border bg-card px-2 py-1.5">
                <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{tr("breakEven")}</div>
                <div className="text-xs font-medium">
                  {!be ? "—" : be.kind === "units" ? `${fmt(be.units)} ${tr("units")}` : be.kind === "no_finite" ? tr("noBreakEven") : <span className="text-muted-foreground">{tr("needBoundary")}</span>}
                </div>
              </div>
              <div className="min-w-[140px] rounded-md border bg-card px-2 py-1.5">
                <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{tr("capacity")}</div>
                <div className="text-xs font-medium">
                  {!cap || cap.kind === "no_data" ? tr("noData") : cap.kind === "unresolved" ? (cap.reason === "mixed_units" ? tr("mixedUnits") : tr("sharedUnresolved")) : `${fmt(cap.perHour)} ${tr("perHour")}`}
                </div>
              </div>
              {p.scenarioCosts && ue && sue && sold != null && (
                <div className="min-w-[180px] rounded-md border bg-card px-2 py-1.5">
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{tr("cashFlowImpact")}</div>
                  <div className="text-xs font-medium tabular-nums">{fmt((sue.contribution - ue.contribution) * sold)}</div>
                  {!p.hasPaymentTiming && <div className="text-[10px] text-muted-foreground">{tr("paymentTimingMissing")}</div>}
                </div>
              )}
            </div>
          )}
          {inv && (
            <div className="rounded-md border bg-card p-2 text-xs">
              <div className="mb-1 font-medium">{tr("inventory")}</div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
                <span>{tr("produced")}: {fmt(produced!)}</span><span>{tr("sold")}: {fmt(sold!)}</span>
                <span>{tr("productionCost")}: {fmt(inv.productionCost)}</span><span>COGS: {fmt(inv.cogs)}</span>
                <span>{tr("closingInventory")}: {fmt(inv.closingUnits)}</span><span>{tr("closingValue")}: {fmt(inv.closingValue)}</span>
              </div>
              {inv.oversold && <div className="text-destructive">{tr("oversold")}</div>}
              <div className="mt-1 text-[10px] text-muted-foreground">{tr("inventoryNote")}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
