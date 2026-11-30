import type { Graph } from "./types";

const djb2 = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

/**
 * Structural hash: what defines the approved calculation boundary
 * (coverage, classification, source ownership, allocation, bindings).
 * Values such as prices, quantities, yields and positions are excluded so that
 * value changes can auto-refresh while structural changes require re-approval.
 */
export function structureHash(g: Graph): string {
  const n = [...g.nodes].sort((a, b) => a.id.localeCompare(b.id)).map((x) =>
    [x.id, x.nodeType, x.behavior, x.entityRef?.kind ?? "", x.entityRef?.id ?? "", x.params.costClass ?? "", x.params.costBehavior ?? ""].join(":"));
  const e = [...g.edges].sort((a, b) => a.id.localeCompare(b.id)).map((x) =>
    [x.id, x.source, x.target, x.edgeType, x.allocationPct ?? "", x.resourceRef ?? ""].join(":"));
  return djb2(n.join("|") + "#" + e.join("|"));
}
