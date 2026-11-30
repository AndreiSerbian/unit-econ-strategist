import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { AlertTriangle, Trash2, Unlink, Link2 } from "lucide-react";
import type { GNode, GEdge, NodeParams, EdgeType, CostClass, CostBehavior, FinancialBehavior, GraphCostResult, CostIssue } from "@/lib/process-flow/types";
import { NODE_SPEC, EDGE_TYPES, OUTPUT_TYPES } from "@/lib/process-flow/nodeCatalog";
import type { AllocationSummary } from "@/lib/process-flow/allocation";
import { NumField, TextField } from "./fields";
import type { LibraryEntity } from "./NodeLibrary";

export interface CanonicalEditors {
  materialPrice: (id: string) => number | null;
  setMaterialPrice: (id: string, v: number) => void;
  productPrice: (id: string) => number | null;
  setProductPrice: (id: string, v: number) => void;
  productCost: (id: string) => number | null;
  deleteEntity: (kind: "product" | "material", id: string) => void;
}

interface Props {
  tr: (k: string, v?: Record<string, string | number>) => string;
  fmt: (n: number) => string;
  node: GNode | null;
  edge: GEdge | null;
  nodes: GNode[];
  entities: LibraryEntity[];
  costs: GraphCostResult | null;
  issues: CostIssue[];
  allocations: AllocationSummary[];
  scenarioMode: boolean;
  paramValue: (n: GNode, param: string) => { value: number | null | undefined; base: number | null | undefined; overridden: boolean };
  onNodeChange: (id: string, patch: Partial<GNode>) => void;
  onParam: (n: GNode, param: string, v: number | null) => void;
  onEdgeChange: (id: string, patch: Partial<GEdge>) => void;
  onEdgeParam: (e: GEdge, param: string, v: number | null) => void;
  onRemoveNode: (id: string) => void;
  onRemoveEdge: (id: string) => void;
  canonical: CanonicalEditors;
  nameOf: (id: string) => string;
  isDemo: boolean;
}

const LINK_KIND: Partial<Record<GNode["nodeType"], LibraryEntity["kind"]>> = {
  material: "material", component: "material", product: "product", service: "product", digital_product: "product",
  expense: "expense", labor: "expense", infrastructure: "expense", equipment: "expense", energy: "expense",
};

export function FlowInspector(p: Props) {
  const { tr, node, edge } = p;
  if (!node && !edge) return <div className="p-4 text-sm text-muted-foreground">{p.issues.length ? null : tr("noSelection")}{p.issues.length > 0 && <IssueList tr={tr} issues={p.issues} nameOf={p.nameOf} />}</div>;
  if (edge) return <EdgeInspector {...p} edge={edge} />;
  return <NodeInspector {...p} node={node!} />;
}

function IssueList({ tr, issues, nameOf }: { tr: Props["tr"]; issues: CostIssue[]; nameOf: (id: string) => string }) {
  if (!issues.length) return null;
  return (
    <div className="space-y-1">
      <Label className="text-xs">{tr("warnings")}</Label>
      {issues.map((i, k) => (
        <div key={k} className="flex gap-1.5 rounded-md bg-warning/10 p-1.5 text-[11px]">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-warning" />
          <span>{tr(`issue.${i.code}`, i.params)}{i.nodeId ? ` — ${nameOf(i.nodeId)}` : ""}</span>
        </div>
      ))}
    </div>
  );
}

function NodeInspector(p: Props & { node: GNode }) {
  const { tr, node: n, fmt } = p;
  const spec = NODE_SPEC[n.nodeType];
  const kind = LINK_KIND[n.nodeType];
  const candidates = p.entities.filter((e) => e.kind === kind);
  const ref = n.entityRef;
  const linkedName = ref ? p.entities.find((e) => e.kind === ref.kind && e.id === ref.id)?.name ?? null : null;
  const disconnected = !!ref && !linkedName;
  const num = (param: keyof NodeParams | "canonical.price", label: string, hint?: string) => {
    const v = p.paramValue(n, param);
    return <NumField key={param} label={label} value={v.value} onCommit={(x) => p.onParam(n, param, x)}
      hint={v.overridden ? `${tr("baseValue")}: ${v.base == null ? "—" : fmt(v.base)}` : hint} />;
  };
  const out = OUTPUT_TYPES.includes(n.nodeType) ? p.costs?.outputs[n.id] : null;
  const ins = p.nodes.length ? [] : [];
  void ins;
  const groups = p.nodes.filter((x) => x.nodeType === "group" && x.id !== n.id);

  return (
    <div className="space-y-3 p-3">
      <div className="flex flex-wrap items-center gap-1">
        <Badge variant="secondary">{tr(`n.${n.nodeType}`)}</Badge>
        <Badge variant="outline">{tr(`cat.${spec.category}`)}</Badge>
        {n.params.illustrative && <Badge variant="outline">{tr("demoBadge")}</Badge>}
      </div>
      {p.scenarioMode && <p className="rounded-md bg-info/10 p-2 text-[11px]">{tr("scenarioEditing")}</p>}
      <TextField label={tr("name")} value={n.label} onCommit={(v) => p.onNodeChange(n.id, { label: v })} />
      <TextField label={tr("description")} value={n.params.note ?? ""} onCommit={(v) => p.onNodeChange(n.id, { params: { ...n.params, note: v || null } })} />

      <div className="space-y-1">
        <Label className="text-xs">{tr("behavior")}</Label>
        <Select value={n.behavior} onValueChange={(v) => p.onNodeChange(n.id, { behavior: v as FinancialBehavior })}>
          <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
          <SelectContent>{(["reference", "cost_source", "transformation", "output", "revenue_source", "structural"] as FinancialBehavior[]).map((b) => <SelectItem key={b} value={b}>{tr(`fb.${b}`)}</SelectItem>)}</SelectContent>
        </Select>
      </div>

      {groups.length > 0 && n.nodeType !== "group" && (
        <div className="space-y-1">
          <Label className="text-xs">{tr("parentGroup")}</Label>
          <Select value={n.parentId ?? "none"} onValueChange={(v) => p.onNodeChange(n.id, { parentId: v === "none" ? null : v })}>
            <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">{tr("noParent")}</SelectItem>
              {groups.map((g) => <SelectItem key={g.id} value={g.id}>{g.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      )}

      {kind && !p.isDemo && (
        <>
          <Separator />
          <div className="space-y-1.5">
            <Label className="text-xs">{tr("linked")}</Label>
            {disconnected && <p className="flex items-center gap-1 text-[11px] text-destructive"><Unlink className="h-3 w-3" />{tr("disconnected")}</p>}
            <Select value={ref ? `${ref.kind}:${ref.id}` : "none"} onValueChange={(v) => {
              if (v === "none") return p.onNodeChange(n.id, { entityRef: null });
              const [k, ...rest] = v.split(":"); const id = rest.join(":");
              const e = candidates.find((c) => c.id === id);
              p.onNodeChange(n.id, { entityRef: { kind: k as LibraryEntity["kind"], id }, label: n.label || e?.name || n.label });
            }}>
              <SelectTrigger className="h-8"><SelectValue placeholder={tr("notLinked")} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{tr("notLinked")}</SelectItem>
                {candidates.map((c) => <SelectItem key={c.id} value={`${c.kind}:${c.id}`}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
            {ref?.kind === "material" && linkedName && (
              p.scenarioMode ? num("canonical.price", `${tr("unitCost")} (${tr("scenario")})`)
                : <NumField label={tr("canonicalValue")} value={p.canonical.materialPrice(ref.id)} hint={tr("editCanonical")}
                    onCommit={(v) => v != null && p.canonical.setMaterialPrice(ref.id, v)} />
            )}
            {ref?.kind === "product" && linkedName && (
              <>
                <NumField label={`${tr("revenuePerUnit")} — ${tr("canonicalValue")}`} value={p.canonical.productPrice(ref.id)} hint={tr("editCanonical")}
                  onCommit={(v) => v != null && p.canonical.setProductPrice(ref.id, v)} disabled={p.scenarioMode} />
                <p className="text-[11px] text-muted-foreground">{tr("existingCost")}: {fmt(p.canonical.productCost(ref.id) ?? 0)}</p>
              </>
            )}
            {ref && (
              <div className="flex flex-wrap gap-1">
                <Button size="sm" variant="outline" onClick={() => p.onNodeChange(n.id, { entityRef: null })}><Unlink className="mr-1 h-3 w-3" />{tr("unlink")}</Button>
                {(ref.kind === "material" || ref.kind === "product") && linkedName && (
                  <AlertDialog>
                    <AlertDialogTrigger asChild><Button size="sm" variant="outline" className="text-destructive">{tr("deleteEntity")}</Button></AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader><AlertDialogTitle>{tr("deleteEntity")}</AlertDialogTitle><AlertDialogDescription>{tr("deleteEntityConfirm")}</AlertDialogDescription></AlertDialogHeader>
                      <AlertDialogFooter><AlertDialogCancel>{tr("cancel")}</AlertDialogCancel>
                        <AlertDialogAction onClick={() => p.canonical.deleteEntity(ref.kind as "product" | "material", ref.id)}>{tr("confirm")}</AlertDialogAction></AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}
              </div>
            )}
            {!ref && candidates.length === 0 && <p className="flex items-center gap-1 text-[11px] text-muted-foreground"><Link2 className="h-3 w-3" />{tr("notLinked")}</p>}
          </div>
        </>
      )}

      <Separator />
      {n.behavior === "cost_source" && (
        <div className="grid grid-cols-2 gap-2">
          <ClassSelect tr={tr} value={n.params.costClass} onChange={(v) => p.onNodeChange(n.id, { params: { ...n.params, costClass: v } })} />
          <div className="space-y-1">
            <Label className="text-xs">{tr("costBehavior")}</Label>
            <Select value={n.params.costBehavior ?? "variable"} onValueChange={(v) => p.onNodeChange(n.id, { params: { ...n.params, costBehavior: v as CostBehavior } })}>
              <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="variable">{tr("beh.variable")}</SelectItem><SelectItem value="fixed">{tr("beh.fixed")}</SelectItem></SelectContent>
            </Select>
          </div>
          {!ref && (n.params.costBehavior === "fixed" ? num("fixedCostPerPeriod", tr("fixedCostPerPeriod")) : num("unitCost", tr("unitCost")))}
          <TextField label={tr("unit")} value={n.params.unit ?? ""} onCommit={(v) => p.onNodeChange(n.id, { params: { ...n.params, unit: v || null } })} />
        </div>
      )}
      {n.behavior === "transformation" && (
        <div className="grid grid-cols-2 gap-2">
          {num("incrementalCost", tr("incrementalCost"))}
          <ClassSelect tr={tr} value={n.params.costClass} onChange={(v) => p.onNodeChange(n.id, { params: { ...n.params, costClass: v } })} />
          {num("grossOutput", tr("grossOutput"))}
          {num("yieldRate", tr("yieldRate"))}
          {num("capacityPerHour", tr("capacityPerHour"))}
          {num("demandPerHour", tr("demandPerHour"))}
          <TextField label={tr("unit")} value={n.params.unit ?? ""} onCommit={(v) => p.onNodeChange(n.id, { params: { ...n.params, unit: v || null } })} />
        </div>
      )}
      {n.behavior === "output" && (
        <div className="grid grid-cols-2 gap-2">
          {num("plannedProduction", tr("plannedProduction"))}
          {num("modeledProduction", tr("modeledProduction"))}
          {num("openingInventory", tr("openingInventory"))}
          {num("fixedCostBoundary", tr("fixedCostBoundary"))}
        </div>
      )}

      {out && (
        <>
          <Separator />
          <div className="space-y-1 text-xs">
            <Label className="text-xs">{tr("breakdown")}</Label>
            {out.status !== "ok" && <Badge variant="destructive">{tr(out.status === "unresolved" ? "unresolved" : "incomplete")}</Badge>}
            {out.status === "ok" && (
              <div className="space-y-0.5">
                <Row l={tr("class.cogs")} v={fmt(out.perUnit.variableCogs)} />
                <Row l={tr("class.opex")} v={fmt(out.perUnit.variableOpex)} />
                <Row l={tr("class.acquisition")} v={fmt(out.perUnit.acquisition)} />
                <Row l={`${tr("beh.fixed")} (COGS/OPEX)`} v={fmt(out.perUnit.fixedCogs + out.perUnit.fixedOpex)} />
                <Row l={tr("variablePerUnit")} v={fmt(out.totalVariable)} strong />
                <Separator className="my-1" />
                {Object.entries(out.sources).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id, v]) => (
                  <Row key={id} l={`↳ ${p.nameOf(id)}`} v={`${fmt(v)} (${out.totalVariable > 0 ? Math.round((v / out.totalVariable) * 100) : 0}%)`} />
                ))}
              </div>
            )}
          </div>
        </>
      )}
      {p.costs && n.behavior !== "output" && p.costs.nodeUnitCost[n.id] != null && (
        <Row l={tr("variablePerUnit")} v={fmt(p.costs.nodeUnitCost[n.id] as number)} />
      )}

      <IssueList tr={tr} issues={p.issues.filter((i) => i.nodeId === n.id)} nameOf={p.nameOf} />

      <Separator />
      <Button size="sm" variant="outline" className="w-full" onClick={() => p.onRemoveNode(n.id)}><Trash2 className="mr-1 h-3.5 w-3.5" />{tr("removeFromMap")}</Button>
    </div>
  );
}

function Row({ l, v, strong }: { l: string; v: string; strong?: boolean }) {
  return <div className={`flex justify-between gap-2 ${strong ? "font-semibold" : ""}`}><span className="truncate text-muted-foreground">{l}</span><span className="tabular-nums">{v}</span></div>;
}

function ClassSelect({ tr, value, onChange }: { tr: Props["tr"]; value?: CostClass; onChange: (v: CostClass) => void }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs">{tr("costClass")}</Label>
      <Select value={value ?? "cogs"} onValueChange={(v) => onChange(v as CostClass)}>
        <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
        <SelectContent>{(["cogs", "opex", "acquisition", "capex"] as CostClass[]).map((c) => <SelectItem key={c} value={c}>{tr(`class.${c}`)}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
}

function EdgeInspector(p: Props & { edge: GEdge }) {
  const { tr, edge: e } = p;
  const alloc = e.resourceRef ? p.allocations.find((a) => a.resourceRef === e.resourceRef) : null;
  return (
    <div className="space-y-3 p-3">
      <Badge variant="secondary">{tr("edge")}</Badge>
      <p className="text-xs text-muted-foreground">{tr("from")}: {p.nameOf(e.source)} → {tr("to")}: {p.nameOf(e.target)}</p>
      <div className="space-y-1">
        <Label className="text-xs">{tr("edgeType")}</Label>
        <Select value={e.edgeType} onValueChange={(v) => p.onEdgeChange(e.id, { edgeType: v as EdgeType })}>
          <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
          <SelectContent>{EDGE_TYPES.map((t) => <SelectItem key={t} value={t}>{tr(`edge.${t}`)}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <TextField label={tr("label")} value={e.label ?? ""} onCommit={(v) => p.onEdgeChange(e.id, { label: v || null })} />
      <div className="grid grid-cols-2 gap-2">
        <NumField label={tr("quantity")} value={e.quantity} onCommit={(v) => p.onEdgeParam(e, "quantity", v)} />
        <TextField label={tr("unit")} value={e.unit ?? ""} onCommit={(v) => p.onEdgeChange(e.id, { unit: v || null })} />
        <NumField label={tr("allocationPct")} value={e.allocationPct} onCommit={(v) => p.onEdgeParam(e, "allocationPct", v)} />
        <NumField label={tr("paymentDelayDays")} value={e.paymentDelayDays} onCommit={(v) => p.onEdgeChange(e.id, { paymentDelayDays: v })} />
      </div>
      {e.resourceRef && (
        <div className="rounded-md border p-2 text-[11px]">
          <div className="font-medium">{tr("allocation")}</div>
          {alloc ? (
            <span className={alloc.state === "over" ? "text-destructive" : alloc.state === "partial" ? "text-warning" : "text-success"}>
              {tr(`alloc.${alloc.state}`, { pct: alloc.state === "over" ? alloc.totalPct : alloc.unallocatedPct })}
            </span>
          ) : <span className="text-muted-foreground">{tr("analyticalOnly")}</span>}
        </div>
      )}
      <IssueList tr={tr} issues={p.issues.filter((i) => i.edgeId === e.id)} nameOf={p.nameOf} />
      <Button size="sm" variant="outline" className="w-full" onClick={() => p.onRemoveEdge(e.id)}><Trash2 className="mr-1 h-3.5 w-3.5" />{tr("deleteEdge")}</Button>
    </div>
  );
}
