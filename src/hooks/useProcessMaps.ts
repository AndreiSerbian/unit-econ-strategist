// Persistence for Business Flow Studio. Graph data only — canonical company
// data is never written from here except through the atomic RPCs below.
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { GNode, GEdge, Graph } from "@/lib/process-flow/types";
import type { Override } from "@/lib/process-flow/scenario";
import type { ProcessCostSource } from "@/lib/process-flow/integration";
import { structureHash } from "@/lib/process-flow/hash";
import { NODE_SPEC } from "@/lib/process-flow/nodeCatalog";
import type { Json } from "@/integrations/supabase/types";

export interface ProcessMapRow {
  id: string; project_id: string; name: string; business_model: string | null; is_demo: boolean;
  is_financially_active: boolean; graph_revision: number; structure_hash: string | null; viewport: Json | null; updated_at: string;
}
export interface PNode extends GNode { position: { x: number; y: number } }
export interface LoadedGraph { nodes: PNode[]; edges: GEdge[] }

const db = supabase as any; // new tables are typed, but jsonb columns are easier untyped here

export const pfKeys = {
  maps: (p: string) => ["process-maps", p] as const,
  graph: (m: string) => ["process-graph", m] as const,
  overrides: (m: string) => ["process-overrides", m] as const,
  scenarios: (p: string) => ["process-scenarios", p] as const,
  sources: (p: string) => ["process-cost-sources", p] as const,
  allocations: (p: string) => ["process-allocations", p] as const,
};

export function useProcessMapList(projectId: string | null) {
  return useQuery({
    queryKey: pfKeys.maps(projectId ?? "none"),
    enabled: !!projectId,
    queryFn: async (): Promise<ProcessMapRow[]> => {
      const { data, error } = await db.from("process_maps").select("id,project_id,name,business_model,is_demo,is_financially_active,graph_revision,structure_hash,viewport,updated_at").eq("project_id", projectId).order("created_at");
      if (error) throw error;
      return data ?? [];
    },
  });
}

const toNode = (r: any): PNode => ({
  id: r.id, nodeType: r.node_type, label: r.label, behavior: r.financial_behavior, entityRef: r.entity_ref ?? null,
  params: { ...(r.operational_params ?? {}) }, parentId: r.parent_node_id, position: { x: r.position_x, y: r.position_y },
});
const toEdge = (r: any): GEdge => ({
  id: r.id, source: r.source_node_id, target: r.target_node_id, edgeType: r.edge_type, quantity: r.quantity == null ? null : Number(r.quantity),
  unit: r.unit, allocationPct: r.allocation_percentage == null ? null : Number(r.allocation_percentage), resourceRef: r.resource_ref,
  paymentDelayDays: r.flow_params?.paymentDelayDays ?? null, label: r.label,
});

export function useProcessGraph(mapId: string | null) {
  return useQuery({
    queryKey: pfKeys.graph(mapId ?? "none"),
    enabled: !!mapId,
    staleTime: Infinity,
    queryFn: async (): Promise<LoadedGraph> => {
      const [n, e] = await Promise.all([
        db.from("process_nodes").select("*").eq("map_id", mapId),
        db.from("process_edges").select("*").eq("map_id", mapId),
      ]);
      if (n.error) throw n.error; if (e.error) throw e.error;
      return { nodes: (n.data ?? []).map(toNode), edges: (e.data ?? []).map(toEdge) };
    },
  });
}

export async function saveGraph(map: ProcessMapRow, g: LoadedGraph, viewport?: unknown): Promise<{ structureHash: string; graphRevision: number }> {
  const nodeRows = [...g.nodes]
    .sort((a, b) => (a.nodeType === "group" ? -1 : 0) - (b.nodeType === "group" ? -1 : 0))
    .map((n) => ({
      id: n.id, map_id: map.id, project_id: map.project_id, node_type: n.nodeType, category: NODE_SPEC[n.nodeType].category, label: n.label,
      position_x: n.position.x, position_y: n.position.y, parent_node_id: n.parentId ?? null, entity_ref: n.entityRef ?? null,
      financial_behavior: n.behavior, operational_params: n.params ?? {},
    }));
  const edgeRows = g.edges.map((e) => ({
    id: e.id, map_id: map.id, project_id: map.project_id, source_node_id: e.source, target_node_id: e.target, edge_type: e.edgeType,
    quantity: e.quantity ?? null, unit: e.unit ?? null, allocation_percentage: e.allocationPct ?? null, resource_ref: e.resourceRef ?? null,
    flow_params: { paymentDelayDays: e.paymentDelayDays ?? null }, label: e.label ?? null,
  }));
  const [exN, exE] = await Promise.all([
    db.from("process_nodes").select("id").eq("map_id", map.id),
    db.from("process_edges").select("id").eq("map_id", map.id),
  ]);
  const nodeIds = new Set(nodeRows.map((r) => r.id)), edgeIds = new Set(edgeRows.map((r) => r.id));
  const goneE = (exE.data ?? []).map((r: any) => r.id).filter((id: string) => !edgeIds.has(id));
  const goneN = (exN.data ?? []).map((r: any) => r.id).filter((id: string) => !nodeIds.has(id));
  if (goneE.length) { const r = await db.from("process_edges").delete().in("id", goneE); if (r.error) throw r.error; }
  if (goneN.length) { const r = await db.from("process_nodes").delete().in("id", goneN); if (r.error) throw r.error; }
  // groups first so children can reference them
  const groups = nodeRows.filter((r) => r.node_type === "group"), rest = nodeRows.filter((r) => r.node_type !== "group");
  for (const chunk of [groups, rest]) if (chunk.length) { const r = await db.from("process_nodes").upsert(chunk); if (r.error) throw r.error; }
  if (edgeRows.length) { const r = await db.from("process_edges").upsert(edgeRows); if (r.error) throw r.error; }
  const hash = structureHash(g as Graph);
  const rev = (map.graph_revision ?? 0) + 1;
  const u = await db.from("process_maps").update({ structure_hash: hash, graph_revision: rev, viewport: viewport ?? map.viewport }).eq("id", map.id);
  if (u.error) throw u.error;
  return { structureHash: hash, graphRevision: rev };
}

export function useProcessMapMutations(projectId: string | null) {
  const qc = useQueryClient();
  const inval = () => qc.invalidateQueries({ queryKey: pfKeys.maps(projectId ?? "none") });
  const create = useMutation({
    mutationFn: async (a: { name: string; businessModel: string; isDemo?: boolean; graph: LoadedGraph }) => {
      const { data, error } = await db.from("process_maps").insert({ project_id: projectId, name: a.name, business_model: a.businessModel, is_demo: !!a.isDemo }).select().single();
      if (error) throw error;
      await saveGraph(data, a.graph);
      return data as ProcessMapRow;
    },
    onSuccess: inval,
  });
  const rename = useMutation({
    mutationFn: async (a: { id: string; name: string }) => { const r = await db.from("process_maps").update({ name: a.name }).eq("id", a.id); if (r.error) throw r.error; },
    onSuccess: inval,
  });
  const remove = useMutation({
    mutationFn: async (id: string) => { const r = await db.from("process_maps").delete().eq("id", id); if (r.error) throw r.error; },
    onSuccess: () => { inval(); qc.invalidateQueries({ queryKey: pfKeys.sources(projectId ?? "none") }); },
  });
  return { create, rename, remove };
}

// ---------- Scenarios (stable ids from the existing scenarios table) ----------
export function useProjectScenarios(projectId: string | null) {
  return useQuery({
    queryKey: pfKeys.scenarios(projectId ?? "none"),
    enabled: !!projectId,
    queryFn: async (): Promise<Record<string, string>> => {
      const { data, error } = await db.from("scenarios").select("id,scenario_type").eq("project_id", projectId);
      if (error) throw error;
      return Object.fromEntries((data ?? []).map((r: any) => [r.scenario_type, r.id]));
    },
  });
}

export function useScenarioOverrides(mapId: string | null) {
  return useQuery({
    queryKey: pfKeys.overrides(mapId ?? "none"),
    enabled: !!mapId,
    queryFn: async (): Promise<(Override & { scenarioId: string; id: string })[]> => {
      const { data, error } = await db.from("process_scenario_overrides").select("*").eq("map_id", mapId);
      if (error) throw error;
      return (data ?? []).map((r: any) => ({ id: r.id, scenarioId: r.scenario_id, targetKind: r.target_kind, targetId: r.target_id, param: r.param, value: r.value == null ? null : Number(r.value) }));
    },
  });
}

export function useOverrideMutations(projectId: string | null, mapId: string | null) {
  const qc = useQueryClient();
  const inval = () => qc.invalidateQueries({ queryKey: pfKeys.overrides(mapId ?? "none") });
  const upsert = useMutation({
    mutationFn: async (o: Override & { scenarioId: string }) => {
      const r = await db.from("process_scenario_overrides").upsert({ project_id: projectId, map_id: mapId, scenario_id: o.scenarioId, target_kind: o.targetKind, target_id: o.targetId, param: o.param, value: o.value },
        { onConflict: "scenario_id,map_id,target_kind,target_id,param" });
      if (r.error) throw r.error;
    },
    onSuccess: inval,
  });
  const clear = useMutation({
    mutationFn: async (a: { scenarioId: string; targetId?: string; param?: string }) => {
      let q = db.from("process_scenario_overrides").delete().eq("map_id", mapId).eq("scenario_id", a.scenarioId);
      if (a.targetId) q = q.eq("target_id", a.targetId);
      if (a.param) q = q.eq("param", a.param);
      const r = await q; if (r.error) throw r.error;
    },
    onSuccess: inval,
  });
  return { upsert, clear };
}

// ---------- Financial integration ----------
export function useProcessCostSources(projectId: string | null) {
  return useQuery({
    queryKey: pfKeys.sources(projectId ?? "none"),
    enabled: !!projectId,
    queryFn: async (): Promise<(ProcessCostSource & { mapId: string | null; outputNodeId: string | null })[]> => {
      const { data, error } = await db.from("products").select("id,cost_source,cost_source_validation_status,cost_source_revision_id,cost_source_map_id,cost_source_output_node_id").eq("project_id", projectId).eq("cost_source", "process");
      if (error) throw error;
      const ids = (data ?? []).map((r: any) => r.cost_source_revision_id).filter(Boolean);
      const revs = ids.length ? await db.from("process_cost_revisions").select("*").in("id", ids) : { data: [] };
      const byId = new Map((revs.data ?? []).map((r: any) => [r.id, r]));
      return (data ?? []).map((r: any) => {
        const rev: any = byId.get(r.cost_source_revision_id);
        return {
          productId: r.id, costSource: r.cost_source, status: r.cost_source_validation_status, mapId: r.cost_source_map_id, outputNodeId: r.cost_source_output_node_id,
          revision: rev ? { id: rev.id, components: rev.components, sensitivities: rev.sensitivities ?? [], sourceInputs: rev.source_inputs ?? {}, structureHash: rev.structure_hash } : null,
        };
      });
    },
  });
}

export function useProjectAllocations(projectId: string | null) {
  return useQuery({
    queryKey: pfKeys.allocations(projectId ?? "none"),
    enabled: !!projectId,
    queryFn: async () => {
      const { data, error } = await db.from("process_edges").select("id,map_id,resource_ref,allocation_percentage,unit,process_maps!inner(is_financially_active)").eq("project_id", projectId).not("resource_ref", "is", null);
      if (error) throw error;
      const maps = new Map<string, { mapId: string; active: boolean; edges: GEdge[] }>();
      for (const r of data ?? []) {
        const m = maps.get(r.map_id) ?? { mapId: r.map_id, active: !!r.process_maps?.is_financially_active, edges: [] };
        m.edges.push({ id: r.id, source: "", target: "", edgeType: "resource", resourceRef: r.resource_ref, allocationPct: r.allocation_percentage == null ? null : Number(r.allocation_percentage), unit: r.unit });
        maps.set(r.map_id, m);
      }
      return [...maps.values()];
    },
  });
}

export function useCostSourceMutations(projectId: string | null) {
  const qc = useQueryClient();
  const inval = () => {
    qc.invalidateQueries({ queryKey: pfKeys.sources(projectId ?? "none") });
    qc.invalidateQueries({ queryKey: pfKeys.maps(projectId ?? "none") });
    qc.invalidateQueries({ queryKey: pfKeys.allocations(projectId ?? "none") });
  };
  const activate = useMutation({
    mutationFn: async (a: { productId: string; mapId: string; outputNodeId: string; structureHash: string; sourceInputs: unknown; components: unknown; allocations: unknown; sensitivities: unknown }) => {
      const { data, error } = await supabase.rpc("activate_process_cost_source", {
        p_product_id: a.productId, p_map_id: a.mapId, p_output_node_id: a.outputNodeId, p_expected_structure_hash: a.structureHash,
        p_source_inputs: a.sourceInputs as Json, p_components: a.components as Json, p_allocations: a.allocations as Json, p_sensitivities: a.sensitivities as Json,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: inval,
  });
  const restore = useMutation({
    mutationFn: async (productId: string) => { const { error } = await supabase.rpc("restore_existing_cost_source", { p_product_id: productId }); if (error) throw error; },
    onSuccess: inval,
  });
  const setStatus = useMutation({
    mutationFn: async (a: { productId: string; status: "valid" | "invalid" | "stale" }) => {
      const r = await db.from("products").update({ cost_source_validation_status: a.status }).eq("id", a.productId).eq("cost_source", "process");
      if (r.error) throw r.error;
    },
    onSuccess: inval,
  });
  return { activate, restore, setStatus };
}

/** Maps a database exception message to a process-flow i18n key. */
export function errorKey(e: unknown): string {
  const m = String((e as any)?.message ?? e);
  if (m.includes("process_allocation_exceeds_100")) return "allocExceeds";
  if (m.includes("process_stale_graph")) return "staleGraph";
  if (m.includes("process_stale_source")) return "staleSource";
  if (m.includes("process_demo_map_not_financial")) return "demoCannotActivate";
  return "saveError";
}
