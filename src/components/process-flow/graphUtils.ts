import dagre from "@dagrejs/dagre";
import type { Node, Edge } from "@xyflow/react";
import type { GEdge, Graph } from "@/lib/process-flow/types";
import { EDGE_TOKEN, NODE_SPEC } from "@/lib/process-flow/nodeCatalog";
import type { PNode } from "@/hooks/useProcessMaps";
import type { FlowNodeData } from "./FlowNodeCard";

export const newId = () => crypto.randomUUID();

export function toRFNodes(nodes: PNode[]): Node<FlowNodeData>[] {
  const collapsed = new Set(nodes.filter((n) => n.nodeType === "group" && n.params.collapsed).map((n) => n.id));
  // React Flow requires parents before children
  const sorted = [...nodes].sort((a, b) => (a.nodeType === "group" ? 0 : 1) - (b.nodeType === "group" ? 0 : 1));
  return sorted.map((n) => ({
    id: n.id, type: "flow", position: n.position, data: { g: { ...n, position: undefined } as any },
    parentId: n.parentId ?? undefined,
    hidden: !!n.parentId && collapsed.has(n.parentId),
    style: n.nodeType === "group" ? { width: (n.params as any).w ?? 420, height: n.params.collapsed ? 40 : (n.params as any).h ?? 240 } : undefined,
    zIndex: n.nodeType === "group" ? -1 : undefined,
  }));
}

export function edgeStyle(e: GEdge, opts: { dim?: boolean; hl?: boolean; hidden?: boolean } = {}): Pick<Edge, "style" | "animated" | "hidden"> {
  const t = EDGE_TOKEN[e.edgeType];
  return {
    style: { stroke: `hsl(var(${t.token}))`, strokeWidth: opts.hl ? 3 : 1.75, strokeDasharray: t.dashed ? "6 4" : undefined, opacity: opts.dim ? 0.15 : 1 },
    animated: e.edgeType === "financial",
    hidden: opts.hidden,
  };
}

export function toRFEdges(edges: GEdge[], label: (e: GEdge) => string | undefined): Edge<{ g: GEdge }>[] {
  return edges.map((e) => ({ id: e.id, source: e.source, target: e.target, type: "smoothstep", data: { g: e }, label: label(e), ...edgeStyle(e) }));
}

export function fromRF(nodes: Node<FlowNodeData>[], edges: Edge<{ g: GEdge }>[]): { nodes: PNode[]; edges: GEdge[] } {
  return {
    nodes: nodes.map((n) => {
      const g = n.data.g;
      const params = { ...g.params } as any;
      if (g.nodeType === "group") { params.w = n.measured?.width ?? (n.style as any)?.width ?? params.w; if (!g.params.collapsed) params.h = n.measured?.height ?? (n.style as any)?.height ?? params.h; }
      return { ...g, params, parentId: n.parentId ?? null, position: { x: n.position.x, y: n.position.y } };
    }),
    edges: edges.map((e) => ({ ...e.data!.g, source: e.source, target: e.target })),
  };
}

export const asGraph = (g: { nodes: PNode[]; edges: GEdge[] }): Graph => ({ nodes: g.nodes, edges: g.edges });

export function autoLayout(nodes: PNode[], edges: GEdge[]): PNode[] {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: "LR", nodesep: 40, ranksep: 70 });
  g.setDefaultEdgeLabel(() => ({}));
  const top = nodes.filter((n) => !n.parentId && n.nodeType !== "group");
  top.forEach((n) => g.setNode(n.id, { width: 200, height: 80 }));
  edges.forEach((e) => { if (g.hasNode(e.source) && g.hasNode(e.target)) g.setEdge(e.source, e.target); });
  dagre.layout(g);
  return nodes.map((n) => {
    if (!g.hasNode(n.id)) return n;
    const p = g.node(n.id);
    return { ...n, position: { x: p.x - 100, y: p.y - 40 } };
  });
}

/** Clone a graph with fresh ids (used for "demo as template" and paste). */
export function remapIds(nodes: PNode[], edges: GEdge[]): { nodes: PNode[]; edges: GEdge[] } {
  const m = new Map(nodes.map((n) => [n.id, newId()]));
  return {
    nodes: nodes.map((n) => ({ ...n, id: m.get(n.id)!, parentId: n.parentId ? m.get(n.parentId) ?? null : null })),
    edges: edges.filter((e) => m.has(e.source) && m.has(e.target)).map((e) => ({ ...e, id: newId(), source: m.get(e.source)!, target: m.get(e.target)! })),
  };
}

export const specOf = (t: PNode["nodeType"]) => NODE_SPEC[t];
