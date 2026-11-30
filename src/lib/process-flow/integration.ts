// The ONE shared integration path from approved process costs into the
// existing financial model (Metrics, Cash Flow, scenarios, Summary).
// Products without an activated process cost source are returned untouched.
import type { CostBreakdown } from "./types";

export type ValidationStatus = "draft" | "pending" | "valid" | "invalid" | "stale";

/** Components of the canonical product that an approved revision replaces. */
export interface ReplacedComponents { cost?: number; logisticsToClientPerUnit?: number }

export interface RevisionComponents {
  replaced: ReplacedComponents;
  breakdown: CostBreakdown;
  totalVariable: number;
  fullAllocated: number;
  existing: { cost: number; logisticsToClientPerUnit?: number };
}

export interface MaterialSensitivity { materialId: string; qtyPerUnit: number; target: keyof ReplacedComponents }

export interface ProcessCostSource {
  productId: string;
  costSource: "existing" | "process";
  status: ValidationStatus | null;
  revision?: {
    id: string;
    components: RevisionComponents;
    sensitivities: MaterialSensitivity[];
    sourceInputs: { materials?: Record<string, number> };
  } | null;
}

export type ProcessCostState = "applied" | "auto_refreshed" | "invalid" | "stale";

export interface ProcessCostNotice { productId: string; productName: string; state: ProcessCostState; reason?: string }

interface ProductLike { id: string; name: string; cost: number; logisticsToClientPerUnit?: number }

export function applyProcessCostSources<P extends ProductLike>(
  products: P[],
  sources: ProcessCostSource[],
  materialPrices: Record<string, number>,
): { products: (P & { processCostState?: ProcessCostState })[]; notices: ProcessCostNotice[] } {
  const bySrc = new Map(sources.filter((s) => s.costSource === "process").map((s) => [s.productId, s]));
  if (!bySrc.size) return { products, notices: [] };
  const notices: ProcessCostNotice[] = [];
  const out = products.map((p) => {
    const s = bySrc.get(p.id);
    if (!s) return p;
    const rev = s.revision;
    if (!rev) {
      notices.push({ productId: p.id, productName: p.name, state: "invalid", reason: "no_revision" });
      return { ...p, processCostState: "invalid" as const };
    }
    const next: P & { processCostState?: ProcessCostState } = { ...p };
    const rep = rev.components.replaced;
    let refreshed = false;
    let broken: string | null = null;
    const adj: ReplacedComponents = { ...rep };
    for (const sens of rev.sensitivities) {
      const now = materialPrices[sens.materialId];
      const then = rev.sourceInputs.materials?.[sens.materialId];
      if (now == null) { broken = "material_deleted"; continue; }
      if (then != null && now !== then && adj[sens.target] != null) {
        adj[sens.target] = (adj[sens.target] as number) + sens.qtyPerUnit * (now - then);
        refreshed = true;
      }
    }
    if (adj.cost != null) next.cost = adj.cost;
    if (adj.logisticsToClientPerUnit != null) next.logisticsToClientPerUnit = adj.logisticsToClientPerUnit;
    let state: ProcessCostState = refreshed ? "auto_refreshed" : "applied";
    if (broken || s.status === "invalid") state = "invalid";
    else if (s.status === "stale") state = "stale";
    if (state === "invalid" || state === "stale") {
      // keep last valid values visible for reference only — flagged, never silent
      next.cost = rep.cost ?? p.cost;
      if (rep.logisticsToClientPerUnit != null) next.logisticsToClientPerUnit = rep.logisticsToClientPerUnit;
    }
    next.processCostState = state;
    if (state !== "applied") notices.push({ productId: p.id, productName: p.name, state, reason: broken ?? undefined });
    return next;
  });
  return { products: out, notices };
}
