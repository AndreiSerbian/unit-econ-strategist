import { memo } from "react";
import { Handle, Position, NodeResizer, type NodeProps } from "@xyflow/react";
import { AlertTriangle, Link2, Unlink, ChevronDown, ChevronRight, FlaskConical } from "lucide-react";
import { NODE_SPEC, CATEGORY_TOKEN, OUTPUT_TYPES } from "@/lib/process-flow/nodeCatalog";
import type { GNode } from "@/lib/process-flow/types";
import { ICONS } from "./icons";
import { useFlowCtx } from "./flowContext";
import { cn } from "@/lib/utils";

export interface FlowNodeData extends Record<string, unknown> { g: GNode }

function metricFor(g: GNode, ctx: ReturnType<typeof useFlowCtx>): string | null {
  const { view, costs, utilization, fmt, tr, scenarioCosts } = ctx;
  if (view === "capacity") {
    const u = utilization[g.id];
    if (u) return u.utilization == null ? tr("noData") : `${Math.round(u.utilization)}%`;
    return g.params.capacityPerHour != null ? `${fmt(g.params.capacityPerHour)} ${tr("perHour")}` : null;
  }
  if (view === "simulation" && scenarioCosts && costs) {
    const a = costs.nodeUnitCost[g.id], b = scenarioCosts.nodeUnitCost[g.id];
    if (a != null && b != null && Math.abs(b - a) > 1e-9) return `${fmt(a)} → ${fmt(b)}`;
  }
  if (view === "cost" || view === "process" || view === "simulation") {
    if (OUTPUT_TYPES.includes(g.nodeType)) {
      const o = costs?.outputs[g.id];
      if (!o) return null;
      return o.status === "ok" ? `${tr("variablePerUnit")}: ${fmt(o.totalVariable)}` : tr(o.status === "unresolved" ? "unresolved" : "incomplete");
    }
    const uc = costs?.nodeUnitCost[g.id];
    if (costs?.nodeStatus[g.id] === "unresolved") return tr("unresolved");
    if (uc != null && uc > 0) return fmt(uc);
  }
  return null;
}

export const FlowNodeCard = memo(({ data, selected, id }: NodeProps) => {
  const ctx = useFlowCtx();
  const g = (data as FlowNodeData).g;
  const spec = NODE_SPEC[g.nodeType];
  const Icon = ICONS[spec.icon];
  const token = CATEGORY_TOKEN[spec.category];
  const color = `hsl(var(${token}))`;
  const issues = ctx.issuesByNode[id] ?? 0;
  const dim = ctx.highlight ? !ctx.highlight.has(id) : false;
  const viewDim = (ctx.view === "resource" && !["material", "operational", "external"].includes(spec.category) && spec.category !== "process")
    || (ctx.view === "money" && !["output", "commercial"].includes(spec.category) && g.nodeType !== "expense");
  const entityName = g.entityRef ? ctx.entityName(g.entityRef.kind, g.entityRef.id) : null;
  const disconnected = !!g.entityRef && entityName == null && g.entityRef.kind !== "expense";
  const metric = metricFor(g, ctx);
  const changed = ctx.changedNodes.has(id);

  // cost heat (share of the most expensive node)
  let heat = 0;
  if (ctx.view === "cost" && ctx.costs) {
    const uc = ctx.costs.nodeUnitCost[id];
    if (uc != null && ctx.maxCostShare > 0) heat = Math.min(1, uc / ctx.maxCostShare);
  }
  const util = ctx.view === "capacity" ? ctx.utilization[id] : undefined;

  if (g.nodeType === "group") {
    return (
      <div className={cn("h-full w-full rounded-xl border-2 border-dashed bg-muted/30", selected && "ring-2 ring-primary", dim && "opacity-30")} style={{ borderColor: color }}>
        <NodeResizer isVisible={selected} minWidth={200} minHeight={120} />
        <button type="button" className="nodrag flex items-center gap-1 px-2 py-1 text-xs font-medium text-muted-foreground" onClick={() => ctx.toggleCollapse(id)}>
          {g.params.collapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          {Icon && <Icon className="h-3.5 w-3.5" />} {g.label}
        </button>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "relative w-[190px] rounded-lg border bg-card text-card-foreground shadow-sm transition-opacity",
        selected && "ring-2 ring-primary",
        (dim || viewDim) && "opacity-30",
        changed && "ring-2 ring-warning",
      )}
      style={{ borderLeft: `4px solid ${color}`, boxShadow: heat ? `0 0 0 ${2 + heat * 4}px hsl(var(--destructive) / ${0.15 + heat * 0.45})` : undefined }}
      data-testid={`flow-node-${g.nodeType}`}
    >
      <Handle type="target" position={Position.Left} className="!h-2.5 !w-2.5 !bg-muted-foreground" />
      <div className="flex items-start gap-2 p-2">
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md" style={{ background: `hsl(var(${token}) / 0.15)`, color }}>
          {Icon && <Icon className="h-4 w-4" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium leading-tight" title={g.label}>{g.label}</div>
          <div className="truncate text-[10px] uppercase tracking-wide text-muted-foreground">{ctx.tr(`n.${g.nodeType}`)}</div>
        </div>
        <div className="flex flex-col items-end gap-0.5">
          {g.entityRef && (disconnected
            ? <Unlink className="h-3.5 w-3.5 text-destructive" aria-label={ctx.tr("disconnected")} />
            : <Link2 className="h-3.5 w-3.5 text-primary" aria-label={ctx.tr("linked")} />)}
          {issues > 0 && <AlertTriangle className="h-3.5 w-3.5 text-warning" aria-label={ctx.tr("warnings")} />}
          {g.params.illustrative && <FlaskConical className="h-3.5 w-3.5 text-muted-foreground" aria-label={ctx.tr("demoBadge")} />}
        </div>
      </div>
      {(metric || entityName || util) && (
        <div className="border-t px-2 py-1 text-[11px] text-muted-foreground">
          {entityName && <div className="truncate">↳ {entityName}</div>}
          {metric && <div className={cn("truncate font-medium text-foreground", util?.state === "exceeded" && "text-destructive", util?.state === "limited" && "text-warning")}>{metric}</div>}
        </div>
      )}
      <Handle type="source" position={Position.Right} className="!h-2.5 !w-2.5 !bg-muted-foreground" />
    </div>
  );
});
FlowNodeCard.displayName = "FlowNodeCard";
