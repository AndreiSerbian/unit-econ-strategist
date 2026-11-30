import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ReactFlow, ReactFlowProvider, Background, BackgroundVariant, Controls, MiniMap, useNodesState, useEdgesState, useReactFlow,
  type Connection, type Node, type Edge, type NodeChange, type EdgeChange,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { toPng } from "html-to-image";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card } from "@/components/ui/card";
import { Undo2, Redo2, LayoutGrid, Maximize, Download, ImageDown, Plus, FlaskConical, Trash2, Loader2, Check } from "lucide-react";
import { useTranslation } from "@/i18n/LanguageProvider";
import { pfT } from "@/i18n/processFlow";
import type { GEdge, GNode, NodeType, CanonicalData } from "@/lib/process-flow/types";
import { NODE_SPEC, checkConnection, suggestEdgeType, OUTPUT_TYPES } from "@/lib/process-flow/nodeCatalog";
import { computeGraphCosts } from "@/lib/process-flow/costEngine";
import { validateGraph } from "@/lib/process-flow/validation";
import { localUtilization } from "@/lib/process-flow/capacity";
import { traceDependencies, type TraceDirection } from "@/lib/process-flow/trace";
import { applyOverrides, PRICE_PARAM } from "@/lib/process-flow/scenario";
import { summarizeAllocations } from "@/lib/process-flow/allocation";
import { structureHash } from "@/lib/process-flow/hash";
import { buildTemplate, stripIllustrativeValues, TEMPLATE_KINDS, businessTypeToTemplate, type TemplateKind } from "@/lib/process-flow/templates";
import {
  useProcessMapList, useProcessGraph, useProcessMapMutations, saveGraph, useProjectScenarios, useScenarioOverrides, useOverrideMutations,
  useProcessCostSources, useProjectAllocations, useCostSourceMutations, errorKey, type ProcessMapRow, type PNode,
} from "@/hooks/useProcessMaps";
import { FlowContext, type ViewMode, type FlowCtx } from "./flowContext";
import { FlowNodeCard, type FlowNodeData } from "./FlowNodeCard";
import { NodeLibrary, DND_MIME, type LibraryEntity } from "./NodeLibrary";
import { FlowInspector, type CanonicalEditors } from "./FlowInspector";
import { FinancialOverview } from "./FinancialOverview";
import { ReconcileDialog, type ReconcileTarget } from "./ReconcileDialog";
import { toRFNodes, toRFEdges, fromRF, edgeStyle, autoLayout, remapIds, newId } from "./graphUtils";
import { useQueryClient } from "@tanstack/react-query";

export interface StudioProps {
  projectId: string | null;
  businessType: string;
  currency: string;
  products: { id: string; name: string; price: number; cost: number; quantity: number; logisticsToClientPerUnit?: number }[];
  materials: { id: string; name: string; unit: string; pricePerUnit: number }[];
  detailedExpenses?: any;
  setMaterialPrice: (id: string, v: number) => void;
  setProductPrice: (id: string, v: number) => void;
  deleteMaterial: (id: string) => void;
  deleteProduct: (id: string) => void;
}

const nodeTypes = { flow: FlowNodeCard };
const EXPENSE_KEYS: { key: string; cls: "cogs" | "opex" }[] = [
  { key: "productionSalary", cls: "cogs" }, { key: "managementSalary", cls: "opex" }, { key: "officeRent", cls: "opex" },
  { key: "warehouseRent", cls: "cogs" }, { key: "utilities", cls: "opex" }, { key: "subscriptions", cls: "opex" }, { key: "internet", cls: "opex" },
];

export function BusinessFlowStudio(props: StudioProps) {
  const { language, t } = useTranslation();
  const tr = useCallback((k: string, v?: Record<string, string | number>) => pfT(language, k, v), [language]);
  const { data: maps = [], isLoading } = useProcessMapList(props.projectId);
  const [mapId, setMapId] = useState<string | null>(null);
  const { create, remove } = useProcessMapMutations(props.projectId);
  useEffect(() => { if (!mapId && maps.length) setMapId(maps[0].id); if (mapId && maps.length && !maps.some((m) => m.id === mapId)) setMapId(maps[0]?.id ?? null); }, [maps, mapId]);
  const map = maps.find((m) => m.id === mapId) ?? null;

  if (!props.projectId) return <Card className="p-6 text-sm text-muted-foreground">{tr("signIn")}</Card>;

  const createFrom = async (kind: TemplateKind, demo = false, fromDemo?: { nodes: PNode[]; edges: GEdge[] }) => {
    const L = (k: string) => tr(k);
    const g = fromDemo ?? buildTemplate(kind, L);
    try {
      const row = await create.mutateAsync({ name: `${tr(`tplName.${kind}`)}${demo ? "" : ""}`, businessModel: kind, isDemo: demo, graph: g as any });
      setMapId(row.id);
    } catch (e) { toast.error(tr(errorKey(e))); }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div>
          <h2 className="text-lg font-semibold">{tr("title")}</h2>
          <p className="text-xs text-muted-foreground">{tr("subtitle")}</p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {maps.length > 0 && (
            <Select value={mapId ?? ""} onValueChange={setMapId}>
              <SelectTrigger className="h-8 w-[220px]" aria-label={tr("maps")}><SelectValue /></SelectTrigger>
              <SelectContent>{maps.map((m) => <SelectItem key={m.id} value={m.id}>{m.name}{m.is_demo ? " · demo" : ""}</SelectItem>)}</SelectContent>
            </Select>
          )}
          <Select value="" onValueChange={(v) => createFrom(v as TemplateKind, v === "bakery_demo")}>
            <SelectTrigger className="h-8 w-[200px]" aria-label={tr("newMap")}><Plus className="mr-1 h-4 w-4" /><SelectValue placeholder={tr("newMap")} /></SelectTrigger>
            <SelectContent>
              {[...TEMPLATE_KINDS, "bakery_demo" as const].map((k) => <SelectItem key={k} value={k}>{tr(`tplName.${k}`)}</SelectItem>)}
            </SelectContent>
          </Select>
          {map && <Button size="sm" variant="ghost" className="h-8" onClick={() => remove.mutate(map.id)} aria-label={tr("deleteMap")}><Trash2 className="h-4 w-4" /></Button>}
        </div>
      </div>
      {isLoading && <p className="text-sm text-muted-foreground">{tr("loading")}</p>}
      {!isLoading && !maps.length && (
        <Card className="p-6">
          <p className="mb-3 text-sm text-muted-foreground">{tr("noMaps")}</p>
          <div className="flex flex-wrap gap-2">
            {TEMPLATE_KINDS.map((k) => <Button key={k} variant={k === businessTypeToTemplate(props.businessType) ? "default" : "outline"} size="sm" onClick={() => createFrom(k)}>{tr(`tplName.${k}`)}</Button>)}
            <Button variant="outline" size="sm" onClick={() => createFrom("bakery_demo", true)}><FlaskConical className="mr-1 h-4 w-4" />{tr("demoMap")}</Button>
          </div>
        </Card>
      )}
      {map && (
        <ReactFlowProvider key={map.id}>
          <StudioEditor {...props} map={map} tr={tr} t={t}
            onUseDemoAsTemplate={(g) => { const s = stripIllustrativeValues({ nodes: g.nodes, edges: g.edges } as any); const r = remapIds(s.nodes as PNode[], s.edges); createFrom("custom", false, r); }} />
        </ReactFlowProvider>
      )}
    </div>
  );
}

type Scen = "current" | "scenarioA" | "scenarioB";

function StudioEditor(p: StudioProps & { map: ProcessMapRow; tr: FlowCtx["tr"]; t: (k: string) => string; onUseDemoAsTemplate: (g: { nodes: PNode[]; edges: GEdge[] }) => void }) {
  const { tr, map } = p;
  const qc = useQueryClient();
  const rf = useReactFlow();
  const { data: loaded, isLoading } = useProcessGraph(map.id);
  const [nodes, setNodes, onNodesChangeBase] = useNodesState<Node<FlowNodeData>>([]);
  const [edges, setEdges, onEdgesChangeBase] = useEdgesState<Edge<{ g: GEdge }>>([]);
  const [ready, setReady] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [savedHash, setSavedHash] = useState<string | null>(map.structure_hash);
  const [sel, setSel] = useState<{ node?: string; edge?: string }>({});
  const [view, setView] = useState<ViewMode>("process");
  const [traceDir, setTraceDir] = useState<TraceDirection | null>(null);
  const [scen, setScen] = useState<Scen>("current");
  const [selectedOutput, setSelectedOutput] = useState<string | null>(null);
  const [reconcile, setReconcile] = useState<ReconcileTarget | null>(null);
  const hist = useRef<{ past: string[]; future: string[] }>({ past: [], future: [] });
  const clip = useRef<{ nodes: PNode[]; edges: GEdge[] } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef(map); mapRef.current = map;

  const fmt = useCallback((n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 }), []);

  // ---- load
  useEffect(() => {
    if (!loaded || ready) return;
    setNodes(toRFNodes(loaded.nodes));
    setEdges(toRFEdges(loaded.edges, (e) => e.label ?? undefined));
    setReady(true);
    setTimeout(() => rf.fitView({ padding: 0.15 }), 50);
  }, [loaded, ready, setNodes, setEdges, rf]);

  const graph = useMemo(() => fromRF(nodes, edges), [nodes, edges]);
  const snapshot = () => JSON.stringify(graph);
  const pushHistory = () => { hist.current.past.push(snapshot()); if (hist.current.past.length > 80) hist.current.past.shift(); hist.current.future = []; };
  const restore = (s: string) => { const g = JSON.parse(s); setNodes(toRFNodes(g.nodes)); setEdges(toRFEdges(g.edges, (e) => e.label ?? undefined)); setDirty(true); };
  const undo = () => { const s = hist.current.past.pop(); if (!s) return; hist.current.future.push(snapshot()); restore(s); };
  const redo = () => { const s = hist.current.future.pop(); if (!s) return; hist.current.past.push(snapshot()); restore(s); };

  // ---- canonical data (read-only for the engine)
  const canon: CanonicalData = useMemo(() => {
    const de = p.detailedExpenses?.fixedCosts ?? {};
    return {
      materials: Object.fromEntries(p.materials.map((m) => [m.id, { name: m.name, price: m.pricePerUnit, unit: m.unit }])),
      products: Object.fromEntries(p.products.map((x) => [x.id, { name: x.name, price: x.price, cost: x.cost, quantity: x.quantity, logisticsToClientPerUnit: x.logisticsToClientPerUnit }])),
      expenses: Object.fromEntries(EXPENSE_KEYS.filter((k) => typeof de[k.key] === "number").map((k) => [k.key, { name: p.t(`expenses.${k.key}`), amount: de[k.key], costClass: k.cls, costBehavior: "fixed" as const }])),
    };
  }, [p.materials, p.products, p.detailedExpenses, p]);

  const entities: LibraryEntity[] = useMemo(() => map.is_demo ? [] : [
    ...p.products.map((x) => ({ kind: "product" as const, id: x.id, name: x.name, nodeType: (p.businessType === "services" ? "service" : p.businessType === "saas" ? "digital_product" : "product") as NodeType })),
    ...p.materials.map((m) => ({ kind: "material" as const, id: m.id, name: m.name, nodeType: "material" as NodeType })),
    ...Object.entries(canon.expenses).map(([k, x]) => ({ kind: "expense" as const, id: k, name: x.name, nodeType: "expense" as NodeType })),
  ], [p.products, p.materials, canon.expenses, p.businessType, map.is_demo]);
  const entityName = useCallback((kind: string, id: string) => entities.find((e) => e.kind === kind && e.id === id)?.name ?? null, [entities]);

  // ---- scenarios
  const { data: scenIds = {} } = useProjectScenarios(map.project_id);
  const { data: allOverrides = [] } = useScenarioOverrides(map.id);
  const ovm = useOverrideMutations(map.project_id, map.id);
  const scenarioId = scen === "current" ? null : scenIds[scen] ?? null;
  const overrides = useMemo(() => allOverrides.filter((o) => o.scenarioId === scenarioId), [allOverrides, scenarioId]);

  // ---- calculations
  const costs = useMemo(() => computeGraphCosts(graph, canon), [graph, canon]);
  const scenarioData = useMemo(() => scenarioId && overrides.length ? applyOverrides(graph, canon, overrides) : null, [scenarioId, overrides, graph, canon]);
  const scenarioCosts = useMemo(() => scenarioData ? computeGraphCosts(scenarioData.graph, scenarioData.canon) : null, [scenarioData]);
  const issues = useMemo(() => [...validateGraph(graph), ...costs.issues.filter((i) => i.code !== "cost_cycle").map((i) => ({ ...i, severity: "warning" as const }))], [graph, costs]);
  const issuesByNode = useMemo(() => { const r: Record<string, number> = {}; issues.forEach((i) => { if (i.nodeId) r[i.nodeId] = (r[i.nodeId] ?? 0) + 1; }); Object.values(costs.outputs).forEach((o) => { if (o.status !== "ok") r[o.nodeId] = (r[o.nodeId] ?? 0) + 1; }); return r; }, [issues, costs]);
  const utilization = useMemo(() => Object.fromEntries(localUtilization(scenarioData?.graph ?? graph).map((u) => [u.nodeId, u])), [graph, scenarioData]);
  const highlight = useMemo(() => traceDir && sel.node ? traceDependencies(graph, sel.node, traceDir) : null, [traceDir, sel.node, graph]);
  const changedNodes = useMemo(() => new Set(overrides.filter((o) => o.targetKind === "node").map((o) => o.targetId)), [overrides]);
  const maxCost = useMemo(() => Math.max(0, ...Object.values(costs.nodeUnitCost).map((v) => v ?? 0)), [costs]);

  // project-level allocations: other maps from DB + this map's live edges
  const { data: projAlloc = [] } = useProjectAllocations(map.project_id);
  const allocations = useMemo(() => summarizeAllocations([...projAlloc.filter((m) => m.mapId !== map.id), { mapId: map.id, active: map.is_financially_active, edges: graph.edges }]), [projAlloc, map, graph.edges]);

  // ---- edge styling for trace / views
  useEffect(() => {
    setEdges((es) => es.map((e) => {
      const g = e.data!.g;
      const dim = highlight ? !highlight.edges.has(e.id) : view === "money" ? g.edgeType !== "financial" : view === "resource" ? g.edgeType !== "resource" : false;
      return { ...e, ...edgeStyle(g, { dim, hl: !!highlight?.edges.has(e.id) }) };
    }));
  }, [highlight, view, setEdges]);

  // ---- autosave (graph only)
  const doSave = useCallback(async () => {
    setSaveState("saving");
    try {
      const r = await saveGraph(mapRef.current, fromRF(rf.getNodes() as Node<FlowNodeData>[], rf.getEdges() as Edge<{ g: GEdge }>[]), rf.getViewport());
      mapRef.current = { ...mapRef.current, graph_revision: r.graphRevision, structure_hash: r.structureHash };
      qc.setQueryData(["process-maps", map.project_id], (old: ProcessMapRow[] | undefined) => old?.map((m) => m.id === map.id ? { ...m, graph_revision: r.graphRevision, structure_hash: r.structureHash } : m));
      qc.invalidateQueries({ queryKey: ["process-allocations", map.project_id] });
      setSavedHash(r.structureHash); setDirty(false); setSaveState("saved");
      return r;
    } catch (e) { setSaveState("error"); toast.error(tr(errorKey(e))); throw e; }
  }, [rf, qc, map.id, map.project_id, tr]);
  useEffect(() => { if (!dirty || !ready) return; const h = setTimeout(() => { doSave().catch(() => undefined); }, 1200); return () => clearTimeout(h); }, [dirty, ready, graph, doSave]);

  const mutate = (fn: () => void) => { pushHistory(); fn(); setDirty(true); };

  const onNodesChange = useCallback((chIn: unknown) => {
    const ch = [...(chIn as NodeChange<Node<FlowNodeData>>[])];
    const meaningful = ch.some((c) => c.type === "remove" || (c.type === "position" && c.dragging === false) || c.type === "dimensions" && (c as any).resizing === false);
    if (ch.some((c) => c.type === "remove")) pushHistory();
    onNodesChangeBase(chIn as any);
    if (meaningful) setDirty(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onNodesChangeBase, graph]);
  const onEdgesChange = useCallback((chIn: unknown) => {
    const ch = [...(chIn as EdgeChange<Edge<{ g: GEdge }>>[])];
    if (ch.some((c) => c.type === "remove")) { pushHistory(); setDirty(true); }
    onEdgesChangeBase(chIn as any);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onEdgesChangeBase, graph]);

  const onConnect = useCallback((c: Connection) => {
    const s = graph.nodes.find((n) => n.id === c.source), tg = graph.nodes.find((n) => n.id === c.target);
    if (!s || !tg) return;
    const type = suggestEdgeType(NODE_SPEC[s.nodeType], NODE_SPEC[tg.nodeType]);
    const chk = checkConnection(s.nodeType, tg.nodeType, type, s.id === tg.id);
    if (!chk.ok) { toast.error(`${tr("connectRejected")}: ${tr(`issue.${(chk as { code: string }).code}`)}`); return; }
    const resourceRef = s.entityRef && (s.entityRef.kind === "expense" || s.entityRef.kind === "material") ? `${s.entityRef.kind}:${s.entityRef.id}` : null;
    const ge: GEdge = { id: newId(), source: s.id, target: tg.id, edgeType: type, quantity: type === "material" || type === "resource" ? 1 : null, resourceRef };
    mutate(() => setEdges((es) => [...es, ...toRFEdges([ge], () => undefined)]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, tr, setEdges]);

  const addNode = useCallback((type: NodeType, entity?: LibraryEntity, pos?: { x: number; y: number }) => {
    const spec = NODE_SPEC[type];
    const position = pos ?? rf.screenToFlowPosition({ x: (wrapRef.current?.getBoundingClientRect().left ?? 0) + 300, y: (wrapRef.current?.getBoundingClientRect().top ?? 0) + 200 });
    const g: PNode = { id: newId(), nodeType: type, label: entity?.name ?? tr(`n.${type}`), behavior: spec.behavior, entityRef: entity ? { kind: entity.kind, id: entity.id } : null,
      params: { ...spec.defaults, ...(entity?.kind === "expense" ? { costBehavior: "fixed" as const, costClass: canon.expenses[entity.id]?.costClass } : {}) }, position };
    mutate(() => setNodes((ns) => [...ns, ...toRFNodes([g])]));
    setSel({ node: g.id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rf, tr, setNodes, canon.expenses]);

  const onDrop = useCallback((ev: React.DragEvent) => {
    ev.preventDefault();
    const raw = ev.dataTransfer.getData(DND_MIME); if (!raw) return;
    const d = JSON.parse(raw);
    addNode(d.type, d.entity, rf.screenToFlowPosition({ x: ev.clientX, y: ev.clientY }));
  }, [addNode, rf]);

  const updateNode = (id: string, patch: Partial<GNode>) => mutate(() => setNodes((ns) => {
    let next = ns.map((n) => n.id === id ? { ...n, data: { g: { ...n.data.g, ...patch, params: patch.params ?? n.data.g.params } } } : n);
    if ("parentId" in patch) {
      const abs = (nid: string | undefined): { x: number; y: number } => { const n = next.find((x) => x.id === nid); if (!n) return { x: 0, y: 0 }; const pp = abs(n.parentId); return { x: n.position.x + pp.x, y: n.position.y + pp.y }; };
      const me = next.find((n) => n.id === id)!; const a = abs(id); const pa = patch.parentId ? abs(patch.parentId) : { x: 0, y: 0 };
      next = next.map((n) => n.id === id ? { ...n, parentId: patch.parentId ?? undefined, position: { x: a.x - pa.x, y: a.y - pa.y } } : n);
      void me;
      next = [...next.filter((n) => n.data.g.nodeType === "group"), ...next.filter((n) => n.data.g.nodeType !== "group")];
    }
    if (patch.params && "collapsed" in patch.params) next = toRFNodes(fromRF(next, []).nodes);
    return next;
  }));
  const updateEdge = (id: string, patch: Partial<GEdge>) => mutate(() => setEdges((es) => es.map((e) => e.id === id ? { ...e, label: patch.label !== undefined ? patch.label ?? undefined : e.label, data: { g: { ...e.data!.g, ...patch } }, ...edgeStyle({ ...e.data!.g, ...patch }) } : e)));
  const toggleCollapse = (id: string) => { const n = graph.nodes.find((x) => x.id === id); if (n) updateNode(id, { params: { ...n.params, collapsed: !n.params.collapsed } }); };

  // scenario-aware parameter editing (base values never mutated in scenario mode)
  const paramValue = (n: GNode, param: string) => {
    const base = param === PRICE_PARAM ? (n.entityRef?.kind === "material" ? canon.materials[n.entityRef.id]?.price : n.params.unitCost) : (n.params as any)[param];
    const o = overrides.find((x) => x.targetKind === "node" && x.targetId === n.id && x.param === param);
    return { value: o ? o.value : base, base, overridden: !!o };
  };
  const onParam = (n: GNode, param: string, v: number | null) => {
    if (scenarioId) { ovm.upsert.mutate({ scenarioId, targetKind: "node", targetId: n.id, param, value: v }); return; }
    if (scen !== "current") { toast.error(tr("scenarioUnavailable")); return; }
    updateNode(n.id, { params: { ...n.params, [param]: v } });
  };
  const onEdgeParam = (e: GEdge, param: string, v: number | null) => {
    if (scenarioId) { ovm.upsert.mutate({ scenarioId, targetKind: "edge", targetId: e.id, param, value: v }); return; }
    updateEdge(e.id, { [param]: v } as Partial<GEdge>);
  };
  const applyScenarioToBase = () => {
    if (!scenarioId || !window.confirm(tr("applyToBaseConfirm"))) return;
    for (const o of overrides) {
      const n = graph.nodes.find((x) => x.id === o.targetId);
      if (o.targetKind === "node" && n) {
        if (o.param === PRICE_PARAM && n.entityRef?.kind === "material" && o.value != null) p.setMaterialPrice(n.entityRef.id, o.value);
        else updateNode(n.id, { params: { ...n.params, [o.param === PRICE_PARAM ? "unitCost" : o.param]: o.value } });
      } else if (o.targetKind === "edge") updateEdge(o.targetId, { [o.param]: o.value } as Partial<GEdge>);
    }
    ovm.clear.mutate({ scenarioId });
  };

  // ---- keyboard: undo/redo/copy/paste
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName; if (tag === "INPUT" || tag === "TEXTAREA") return;
      const mod = e.metaKey || e.ctrlKey; if (!mod) return;
      if (e.key === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
      else if (e.key === "y" || (e.key === "z" && e.shiftKey)) { e.preventDefault(); redo(); }
      else if (e.key === "c") { const ids = new Set(nodes.filter((n) => n.selected).map((n) => n.id)); if (!ids.size) return; clip.current = { nodes: graph.nodes.filter((n) => ids.has(n.id)), edges: graph.edges.filter((x) => ids.has(x.source) && ids.has(x.target)) }; toast.success(tr("copied")); }
      else if (e.key === "v" && clip.current) {
        const r = remapIds(clip.current.nodes.map((n) => ({ ...n, parentId: null, position: { x: n.position.x + 40, y: n.position.y + 40 } })), clip.current.edges);
        mutate(() => { setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), ...toRFNodes(r.nodes).map((n) => ({ ...n, selected: true }))]); setEdges((es) => [...es, ...toRFEdges(r.edges, (x) => x.label ?? undefined)]); });
        toast.success(tr("pasted"));
      }
    };
    window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h);
  });

  // ---- financial integration & revalidation
  const { data: sources = [] } = useProcessCostSources(map.project_id);
  const csm = useCostSourceMutations(map.project_id);
  const costSourceOf = (n: GNode) => {
    if (n.entityRef?.kind !== "product") return null;
    const s = sources.find((x) => x.productId === n.entityRef!.id);
    return s ? { costSource: s.costSource, status: s.status, mapId: s.mapId, outputNodeId: s.outputNodeId } : { costSource: "existing" as const, status: null, mapId: null, outputNodeId: null };
  };
  useEffect(() => {
    if (!ready || dirty || saveState === "saving") return;
    for (const s of sources) {
      if (s.mapId !== map.id || !s.outputNodeId || s.status !== "valid") continue;
      const out = costs.outputs[s.outputNodeId];
      const revHash = (s.revision as any)?.structureHash;
      if (!out || out.status !== "ok") csm.setStatus.mutate({ productId: s.productId, status: "invalid" });
      else if (revHash && savedHash && revHash !== savedHash) csm.setStatus.mutate({ productId: s.productId, status: "stale" });
      else if (s.revision && Math.abs((s.revision.components.replaced.cost ?? 0) - out.perUnit.variableCogs) > 1e-9 && Object.keys(out.materialSensitivity).length === 0) {
        activate(s.productId, s.outputNodeId, { replaceLogistics: s.revision.components.replaced.logisticsToClientPerUnit != null }, true);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, dirty, saveState, sources, costs, savedHash, map.id]);

  const activate = async (productId: string, outputNodeId: string, opts: { replaceLogistics: boolean }, silent = false) => {
    const out = costs.outputs[outputNodeId]; const prod = canon.products[productId];
    if (!out || out.status !== "ok" || !prod) return;
    try {
      const r = dirty ? await doSave() : { structureHash: mapRef.current.structure_hash ?? structureHash(graph) };
      const replaced: Record<string, number> = { cost: out.perUnit.variableCogs };
      if (opts.replaceLogistics) replaced.logisticsToClientPerUnit = out.perUnit.variableOpex;
      const mats = Object.keys(out.materialSensitivity);
      await csm.activate.mutateAsync({
        productId, mapId: map.id, outputNodeId, structureHash: r.structureHash!,
        sourceInputs: { materials: Object.fromEntries(mats.map((m) => [m, canon.materials[m]?.price])) },
        components: { replaced, breakdown: out.perUnit, totalVariable: out.totalVariable, fullAllocated: out.fullAllocated, existing: { cost: prod.cost, logisticsToClientPerUnit: prod.logisticsToClientPerUnit ?? 0 } },
        allocations: graph.edges.filter((e) => e.resourceRef && e.allocationPct != null).map((e) => ({ resourceRef: e.resourceRef, pct: e.allocationPct, edgeId: e.id })),
        sensitivities: mats.map((m) => ({ materialId: m, qtyPerUnit: out.materialSensitivity[m], target: "cost" })),
      });
      if (!silent) toast.success(tr("activated"));
      setReconcile(null);
    } catch (e) { toast.error(tr(errorKey(e))); }
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify({ map: { name: map.name, businessModel: map.business_model, isDemo: map.is_demo, schemaVersion: 1 }, ...graph }, null, 2)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${map.name}.json`; a.click(); URL.revokeObjectURL(a.href);
  };
  const exportPng = async () => {
    const el = wrapRef.current?.querySelector(".react-flow") as HTMLElement | null; if (!el) return;
    const url = await toPng(el, { backgroundColor: getComputedStyle(document.body).backgroundColor, filter: (n) => !(n as HTMLElement).classList?.contains("react-flow__minimap") && !(n as HTMLElement).classList?.contains("react-flow__controls") });
    const a = document.createElement("a"); a.href = url; a.download = `${map.name}.png`; a.click();
  };

  const selNode = sel.node ? graph.nodes.find((n) => n.id === sel.node) ?? null : null;
  const selEdge = sel.edge ? graph.edges.find((e) => e.id === sel.edge) ?? null : null;
  const nameOf = (id: string) => graph.nodes.find((n) => n.id === id)?.label ?? id.slice(0, 6);
  const canonicalEditors: CanonicalEditors = {
    materialPrice: (id) => canon.materials[id]?.price ?? null, setMaterialPrice: p.setMaterialPrice,
    productPrice: (id) => canon.products[id]?.price ?? null, setProductPrice: p.setProductPrice, productCost: (id) => canon.products[id]?.cost ?? null,
    deleteEntity: (k, id) => (k === "material" ? p.deleteMaterial(id) : p.deleteProduct(id)),
  };

  const ctx: FlowCtx = { tr, view, costs, scenarioCosts, utilization, highlight: highlight?.nodes ?? null, issuesByNode, entityName, currency: p.currency, fmt, changedNodes, maxCostShare: maxCost, toggleCollapse };

  if (isLoading || !ready) return <Card className="flex h-[400px] items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 h-4 w-4 animate-spin" />{tr("loading")}</Card>;

  return (
    <FlowContext.Provider value={ctx}>
      <Card ref={wrapRef} className="overflow-hidden bg-background" data-testid="flow-studio">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-1.5 border-b p-2">
          <span className="mr-1 text-sm font-medium">{map.name}</span>
          {map.is_demo && <Badge variant="outline" className="border-warning text-warning"><FlaskConical className="mr-1 h-3 w-3" />{tr("demoBadge")}</Badge>}
          <Badge variant={map.is_financially_active ? "default" : "outline"}>{tr(map.is_financially_active ? "financiallyActive" : "analyticalOnly")}</Badge>
          <span className="text-xs text-muted-foreground" aria-live="polite">
            {saveState === "saving" ? tr("saving") : dirty ? tr("unsaved") : saveState === "error" ? tr("saveError") : <span className="inline-flex items-center"><Check className="mr-0.5 h-3 w-3" />{tr("saved")}</span>}
          </span>
          <div className="ml-auto flex flex-wrap items-center gap-1">
            <Button size="icon" variant="ghost" className="h-8 w-8" onClick={undo} aria-label={tr("undo")}><Undo2 className="h-4 w-4" /></Button>
            <Button size="icon" variant="ghost" className="h-8 w-8" onClick={redo} aria-label={tr("redo")}><Redo2 className="h-4 w-4" /></Button>
            <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={tr("autoLayout")} onClick={() => mutate(() => { const g = autoLayout(graph.nodes, graph.edges); setNodes(toRFNodes(g)); setTimeout(() => rf.fitView({ padding: 0.15 }), 50); })}><LayoutGrid className="h-4 w-4" /></Button>
            <Select value={view} onValueChange={(v) => setView(v as ViewMode)}>
              <SelectTrigger className="h-8 w-[140px]" aria-label={tr("view")}><SelectValue /></SelectTrigger>
              <SelectContent>{(["process", "resource", "cost", "money", "capacity", "simulation"] as ViewMode[]).map((v) => <SelectItem key={v} value={v}>{tr(`view.${v}`)}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={traceDir ?? "off"} onValueChange={(v) => setTraceDir(v === "off" ? null : v as TraceDirection)}>
              <SelectTrigger className="h-8 w-[150px]" aria-label={tr("trace")}><SelectValue placeholder={tr("trace")} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="off">{tr("trace")}: {tr("trace.clear")}</SelectItem>
                <SelectItem value="up">{tr("trace.up")}</SelectItem><SelectItem value="down">{tr("trace.down")}</SelectItem><SelectItem value="both">{tr("trace.both")}</SelectItem>
              </SelectContent>
            </Select>
            {highlight && <Button size="sm" variant="ghost" className="h-8" onClick={() => rf.fitView({ nodes: [...highlight.nodes].map((id) => ({ id })), padding: 0.2 })}>{tr("trace.fit")}</Button>}
            <Select value={scen} onValueChange={(v) => setScen(v as Scen)}>
              <SelectTrigger className="h-8 w-[130px]" aria-label={tr("scenario")}><SelectValue /></SelectTrigger>
              <SelectContent>{(["current", "scenarioA", "scenarioB"] as Scen[]).map((s) => <SelectItem key={s} value={s}>{tr(`scenario.${s}`)}</SelectItem>)}</SelectContent>
            </Select>
            {scenarioId && overrides.length > 0 && <>
              <Button size="sm" variant="outline" className="h-8" onClick={applyScenarioToBase}>{tr("applyToBase")}</Button>
              <Button size="sm" variant="ghost" className="h-8" onClick={() => ovm.clear.mutate({ scenarioId })}>{tr("discard")}</Button>
            </>}
            <Button size="icon" variant="ghost" className="h-8 w-8" onClick={exportJson} aria-label={tr("exportJson")}><Download className="h-4 w-4" /></Button>
            <Button size="icon" variant="ghost" className="h-8 w-8" onClick={exportPng} aria-label={tr("exportPng")}><ImageDown className="h-4 w-4" /></Button>
            <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => wrapRef.current?.requestFullscreen?.()} aria-label={tr("fullscreen")}><Maximize className="h-4 w-4" /></Button>
          </div>
        </div>
        {map.is_demo && (
          <div className="flex flex-wrap items-center gap-2 border-b bg-warning/10 px-3 py-1.5 text-xs">
            <span>{tr("demoNote")}</span>
            <Button size="sm" variant="outline" className="ml-auto h-7" onClick={() => p.onUseDemoAsTemplate(graph)}>{tr("useDemoAsTemplate")}</Button>
          </div>
        )}
        {scen !== "current" && !scenarioId && <div className="border-b bg-muted px-3 py-1 text-xs text-muted-foreground">{tr("scenarioUnavailable")}</div>}
        <p className="border-b px-3 py-1 text-[11px] text-muted-foreground md:hidden">{tr("mobileNote")}</p>
        <div className="flex h-[620px] flex-col md:flex-row">
          <aside className="hidden w-[230px] shrink-0 border-r md:block"><NodeLibrary tr={tr} entities={entities} onAdd={(t, e) => addNode(t, e)} /></aside>
          <div className="relative min-h-[360px] flex-1" onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; }} onDrop={onDrop}>
            <ReactFlow
              nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect}
              onNodeClick={(_, n) => setSel({ node: n.id })} onEdgeClick={(_, e) => setSel({ edge: e.id })} onPaneClick={() => setSel({})}
              onNodeDragStart={() => pushHistory()} snapToGrid snapGrid={[10, 10]} fitView deleteKeyCode={["Delete", "Backspace"]} multiSelectionKeyCode="Shift"
              proOptions={{ hideAttribution: true }} minZoom={0.2}
            >
              <Background variant={BackgroundVariant.Dots} gap={16} size={1} />
              <Controls showInteractive={false} />
              <MiniMap pannable zoomable className="!bg-card" nodeColor={(n) => `hsl(var(--flow-${(NODE_SPEC[(n.data as FlowNodeData).g.nodeType]?.category) ?? "structural"}))`} />
            </ReactFlow>
          </div>
          <aside className="max-h-[620px] w-full shrink-0 overflow-y-auto border-t md:w-[290px] md:border-l md:border-t-0" aria-label={tr("inspector")}>
            <FlowInspector tr={tr} fmt={fmt} node={selNode} edge={selEdge} nodes={graph.nodes} entities={entities} costs={costs}
              issues={selNode || selEdge ? [...issues, ...(selNode && OUTPUT_TYPES.includes(selNode.nodeType) ? [] : [])] : issues}
              allocations={allocations} scenarioMode={!!scenarioId} paramValue={paramValue} onNodeChange={updateNode} onParam={onParam}
              onEdgeChange={updateEdge} onEdgeParam={onEdgeParam} isDemo={map.is_demo}
              onRemoveNode={(id) => mutate(() => { setNodes((ns) => ns.filter((n) => n.id !== id).map((n) => n.parentId === id ? { ...n, parentId: undefined } : n)); setEdges((es) => es.filter((e) => e.source !== id && e.target !== id)); setSel({}); })}
              onRemoveEdge={(id) => mutate(() => { setEdges((es) => es.filter((e) => e.id !== id)); setSel({}); })}
              canonical={canonicalEditors} nameOf={nameOf} />
          </aside>
        </div>
        <FinancialOverview tr={tr} fmt={fmt} graph={graph} scenarioGraph={scenarioData?.graph ?? null} costs={costs} scenarioCosts={scenarioCosts}
          selectedOutput={selectedOutput ?? (selNode && OUTPUT_TYPES.includes(selNode.nodeType) ? selNode.id : null)} onSelectOutput={setSelectedOutput}
          priceOf={(n) => n.entityRef?.kind === "product" ? canon.products[n.entityRef.id]?.price ?? null : map.is_demo ? n.params.illustrativePrice ?? null : null}
          unitsSoldOf={(n) => n.entityRef?.kind === "product" ? canon.products[n.entityRef.id]?.quantity ?? null : map.is_demo ? 700 : null}
          costSourceOf={costSourceOf} isDemo={map.is_demo} mapId={map.id} hasPaymentTiming={graph.edges.some((e) => e.paymentDelayDays != null)}
          onReconcile={(n) => {
            const pid = n.entityRef!.id; const prod = canon.products[pid]; const out = costs.outputs[n.id];
            if (!prod || !out) return;
            setReconcile({ productId: pid, productName: prod.name, outputNodeId: n.id, existingCost: prod.cost, existingLogistics: prod.logisticsToClientPerUnit ?? 0, out, graphCosts: costs });
          }}
          onRestore={(n) => csm.restore.mutate(n.entityRef!.id, { onSuccess: () => toast.success(tr("restored")) })} />
      </Card>
      <ReconcileDialog tr={tr} fmt={fmt} target={reconcile} nameOf={nameOf} busy={csm.activate.isPending} onClose={() => setReconcile(null)}
        onApprove={(o) => reconcile && activate(reconcile.productId, reconcile.outputNodeId, o)} />
    </FlowContext.Provider>
  );
}
