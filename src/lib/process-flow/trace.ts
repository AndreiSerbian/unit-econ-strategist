import type { Graph, EdgeType } from "./types";

/** Information and feedback edges never become dependency paths for cost tracing. */
const TRACE_EDGES: EdgeType[] = ["material", "resource", "waste", "financial", "dependency"];

export type TraceDirection = "up" | "down" | "both";
export interface TraceResult { nodes: Set<string>; edges: Set<string> }

export function traceDependencies(graph: Graph, startId: string, dir: TraceDirection): TraceResult {
  const edges = graph.edges.filter((e) => TRACE_EDGES.includes(e.edgeType));
  const nodes = new Set<string>([startId]);
  const usedEdges = new Set<string>();
  const walk = (forward: boolean) => {
    const q = [startId]; const seen = new Set([startId]);
    while (q.length) {
      const v = q.shift()!;
      for (const e of edges) {
        const from = forward ? e.source : e.target, to = forward ? e.target : e.source;
        if (from !== v) continue;
        usedEdges.add(e.id); nodes.add(to);
        if (!seen.has(to)) { seen.add(to); q.push(to); }
      }
    }
  };
  if (dir !== "up") walk(true);
  if (dir !== "down") walk(false);
  return { nodes, edges: usedEdges };
}
