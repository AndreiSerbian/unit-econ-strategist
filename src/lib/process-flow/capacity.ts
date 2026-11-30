import type { Graph, GNode } from "./types";
import { OUTPUT_TYPES } from "./nodeCatalog";

export interface CapacityThresholds { warn: number; over: number }
export const DEFAULT_THRESHOLDS: CapacityThresholds = { warn: 85, over: 100 };

export type UtilState = "ok" | "limited" | "exceeded" | "no_data";
export interface LocalUtil { nodeId: string; utilization: number | null; state: UtilState }

/** Local utilization = demand / capacity per process node. */
export function localUtilization(graph: Graph, t: CapacityThresholds = DEFAULT_THRESHOLDS): LocalUtil[] {
  return graph.nodes.filter((n) => n.behavior === "transformation").map((n) => {
    const cap = n.params.capacityPerHour, dem = n.params.demandPerHour;
    if (cap == null || !(cap > 0) || dem == null) return { nodeId: n.id, utilization: null, state: "no_data" as const };
    const u = (dem / cap) * 100;
    return { nodeId: n.id, utilization: u, state: u > t.over ? "exceeded" : u > t.warn ? "limited" : "ok" };
  });
}

export type Throughput = { kind: "value"; perHour: number; bottleneckId: string | null } | { kind: "unresolved"; reason: string } | { kind: "no_data" };

/**
 * Global throughput into a node. Sequential chain → min stage; independent
 * parallel lines → sum; shared constrained resources, mixed units or cycles → unresolved.
 */
export function throughputTo(graph: Graph, targetId: string): Throughput {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const flow = graph.edges.filter((e) => e.edgeType === "material");
  const res = graph.edges.filter((e) => e.edgeType === "resource");
  const units = new Set<string>();
  const visiting = new Set<string>();

  const upstreamResources = (id: string, acc = new Set<string>(), seen = new Set<string>()): Set<string> => {
    if (seen.has(id)) return acc; seen.add(id);
    res.filter((e) => e.target === id).forEach((e) => acc.add(e.source));
    flow.filter((e) => e.target === id).forEach((e) => upstreamResources(e.source, acc, seen));
    return acc;
  };
  const upstreamNodes = (id: string, acc = new Set<string>()): Set<string> => {
    flow.filter((e) => e.target === id).forEach((e) => { if (!acc.has(e.source)) { acc.add(e.source); upstreamNodes(e.source, acc); } });
    return acc;
  };

  const tp = (id: string): Throughput => {
    if (visiting.has(id)) return { kind: "unresolved", reason: "cycle" };
    visiting.add(id);
    const n = byId.get(id) as GNode;
    const own = n.behavior === "transformation" && n.params.capacityPerHour != null && n.params.capacityPerHour > 0 ? n.params.capacityPerHour : null;
    if (own != null && n.params.unit) units.add(n.params.unit);
    const preds = flow.filter((e) => e.target === id).map((e) => e.source).filter((p) => byId.get(p)?.behavior === "transformation" || OUTPUT_TYPES.includes(byId.get(p)!.nodeType));
    let up: Throughput = { kind: "no_data" };
    if (preds.length === 1) up = tp(preds[0]);
    else if (preds.length > 1) {
      for (let i = 0; i < preds.length; i++) for (let j = i + 1; j < preds.length; j++) {
        const a = upstreamResources(preds[i]), b = upstreamResources(preds[j]);
        const an = upstreamNodes(preds[i]), bn = upstreamNodes(preds[j]);
        const shared = [...a].some((x) => b.has(x)) || [...an].some((x) => bn.has(x) && byId.get(x)?.params.capacityPerHour != null);
        if (shared) { visiting.delete(id); return { kind: "unresolved", reason: "shared_resource" }; }
      }
      let sum = 0; let bott: string | null = null; let anyData = false;
      for (const p of preds) {
        const r = tp(p);
        if (r.kind === "unresolved") { visiting.delete(id); return r; }
        if (r.kind === "no_data") { visiting.delete(id); return { kind: "unresolved", reason: "parallel_missing_capacity" }; }
        anyData = true; sum += r.perHour; bott = bott ?? r.bottleneckId;
      }
      up = anyData ? { kind: "value", perHour: sum, bottleneckId: null } : { kind: "no_data" };
    }
    visiting.delete(id);
    if (up.kind === "unresolved") return up;
    if (units.size > 1) return { kind: "unresolved", reason: "mixed_units" };
    if (up.kind === "no_data") return own != null ? { kind: "value", perHour: own, bottleneckId: id } : { kind: "no_data" };
    if (own != null && own < up.perHour) return { kind: "value", perHour: own, bottleneckId: id };
    return up;
  };
  return tp(targetId);
}
