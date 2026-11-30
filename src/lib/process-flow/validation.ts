import type { Graph, CostIssue } from "./types";
import { NODE_SPEC, checkConnection, OUTPUT_TYPES } from "./nodeCatalog";
import { findCycles, isCostEdge } from "./costEngine";

export interface ValidationIssue extends CostIssue { severity: "error" | "warning" }

export function validateGraph(g: Graph): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const touched = new Set<string>();
  for (const e of g.edges) {
    const s = byId.get(e.source), t = byId.get(e.target);
    if (!s || !t) { out.push({ severity: "error", code: "edge_dangling", edgeId: e.id }); continue; }
    touched.add(s.id); touched.add(t.id);
    const c = checkConnection(s.nodeType, t.nodeType, e.edgeType, s.id === t.id);
    if (!c.ok) out.push({ severity: "error", code: (c as { code: string }).code, edgeId: e.id });
    if (e.allocationPct != null && (e.allocationPct < 0 || e.allocationPct > 100)) out.push({ severity: "error", code: "allocation_range", edgeId: e.id });
  }
  for (const n of g.nodes) {
    if (n.nodeType === "group" || n.parentId) continue;
    if (!touched.has(n.id)) out.push({ severity: "warning", code: "node_isolated", nodeId: n.id });
  }
  const bound = new Map<string, string>();
  for (const n of g.nodes) {
    if (!OUTPUT_TYPES.includes(n.nodeType)) continue;
    if (!n.entityRef) out.push({ severity: "warning", code: "output_unbound", nodeId: n.id });
    else if (n.entityRef.kind === "product") {
      if (bound.has(n.entityRef.id)) out.push({ severity: "error", code: "duplicate_product_binding", nodeId: n.id });
      bound.set(n.entityRef.id, n.id);
    }
    if (NODE_SPEC[n.nodeType].behavior !== n.behavior) out.push({ severity: "warning", code: "behavior_mismatch", nodeId: n.id });
  }
  const cycles = findCycles(g.nodes.map((n) => n.id), g.edges.filter(isCostEdge));
  cycles.forEach((c) => out.push({ severity: "error", code: "cost_cycle", nodeId: c[0], params: { count: c.length } }));
  return out;
}
