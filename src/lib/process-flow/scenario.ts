import type { Graph, CanonicalData, NodeParams, GEdge } from "./types";

export interface Override { targetKind: "node" | "edge"; targetId: string; param: string; value: number | null }

/** Special param for a linked material node: overrides the canonical price only inside the scenario copy. */
export const PRICE_PARAM = "canonical.price";

/** Returns isolated copies — base graph and canonical data are never mutated. */
export function applyOverrides(graph: Graph, canon: CanonicalData, overrides: Override[]): { graph: Graph; canon: CanonicalData } {
  const g: Graph = structuredClone(graph);
  const c: CanonicalData = structuredClone(canon);
  for (const o of overrides) {
    if (o.targetKind === "node") {
      const n = g.nodes.find((x) => x.id === o.targetId);
      if (!n) continue;
      if (o.param === PRICE_PARAM) {
        if (n.entityRef?.kind === "material" && c.materials[n.entityRef.id] && o.value != null) c.materials[n.entityRef.id].price = o.value;
        else if (!n.entityRef && o.value != null) n.params.unitCost = o.value;
      } else (n.params as Record<string, unknown>)[o.param as keyof NodeParams] = o.value;
    } else {
      const e = g.edges.find((x) => x.id === o.targetId);
      if (e) (e as unknown as Record<string, unknown>)[o.param as keyof GEdge] = o.value;
    }
  }
  return { graph: g, canon: c };
}

export function diff(base: number | null, scen: number | null): { abs: number | null; pct: number | null } {
  if (base == null || scen == null) return { abs: null, pct: null };
  return { abs: scen - base, pct: base !== 0 ? ((scen - base) / Math.abs(base)) * 100 : null };
}
