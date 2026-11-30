// Process cost propagation. Auxiliary analytical module — NOT a second
// financial engine: it only produces structured per-unit breakdowns that the
// shared integration path (integration.ts) may apply after explicit approval.
import type {
  Graph, GNode, GEdge, CanonicalData, CostBreakdown, CostClass, CalcStatus, CostIssue,
  GraphCostResult, OutputCostResult,
} from "./types";
import { COST_EDGE_TYPES, OUTPUT_TYPES } from "./nodeCatalog";

type Vec = Record<"cogs" | "opex" | "acquisition", number>;
const zv = (): Vec => ({ cogs: 0, opex: 0, acquisition: 0 });
const addScaled = (a: Vec, b: Vec, k: number) => { a.cogs += b.cogs * k; a.opex += b.opex * k; a.acquisition += b.acquisition * k; };
const vsum = (v: Vec) => v.cogs + v.opex + v.acquisition;
const addMap = (a: Record<string, number>, b: Record<string, number>, k: number) => {
  for (const [key, val] of Object.entries(b)) a[key] = (a[key] ?? 0) + val * k;
};
const cls = (c: CostClass | undefined): keyof Vec | "capex" => (c === "opex" || c === "acquisition" || c === "capex" ? c : "cogs");

interface NodeState {
  runVar: Vec;
  fixedPerPeriod: Vec;
  sources: Record<string, number>;
  matSens: Record<string, number>;
  transferred: number;
  incremental: number;
  goodOutput: number;
  status: CalcStatus;
  missing: CostIssue[];
  warnings: CostIssue[];
}

export const isCostEdge = (e: GEdge) => COST_EDGE_TYPES.includes(e.edgeType);

/** Tarjan SCC — returns cycles (SCCs with >1 node or a self-loop). */
export function findCycles(nodeIds: string[], edges: { source: string; target: string }[]): string[][] {
  const adj = new Map<string, string[]>();
  nodeIds.forEach((id) => adj.set(id, []));
  edges.forEach((e) => adj.get(e.source)?.push(e.target));
  let index = 0;
  const idx = new Map<string, number>(), low = new Map<string, number>(), onStack = new Set<string>();
  const stack: string[] = [];
  const out: string[][] = [];
  const strong = (v: string) => {
    idx.set(v, index); low.set(v, index); index++; stack.push(v); onStack.add(v);
    for (const w of adj.get(v) ?? []) {
      if (!idx.has(w)) { strong(w); low.set(v, Math.min(low.get(v)!, low.get(w)!)); }
      else if (onStack.has(w)) low.set(v, Math.min(low.get(v)!, idx.get(w)!));
    }
    if (low.get(v) === idx.get(v)) {
      const comp: string[] = [];
      let w: string;
      do { w = stack.pop()!; onStack.delete(w); comp.push(w); } while (w !== v);
      if (comp.length > 1 || (adj.get(v) ?? []).includes(v)) out.push(comp);
    }
  };
  nodeIds.forEach((id) => { if (!idx.has(id)) strong(id); });
  return out;
}

function downstreamOf(start: Iterable<string>, edges: { source: string; target: string }[]): Set<string> {
  const seen = new Set<string>(start);
  const q = [...seen];
  while (q.length) {
    const v = q.shift()!;
    for (const e of edges) if (e.source === v && !seen.has(e.target)) { seen.add(e.target); q.push(e.target); }
  }
  return seen;
}

function resolveResource(n: GNode, canon: CanonicalData, st: NodeState, capex: GraphCostResult["capex"]) {
  const c = cls(n.params.costClass);
  const ref = n.entityRef;
  if (c === "capex") {
    capex.push({ nodeId: n.id, amount: n.params.fixedCostPerPeriod ?? null });
    return;
  }
  if (ref?.kind === "material") {
    const m = canon.materials[ref.id];
    if (!m) { st.missing.push({ code: "entity_disconnected", nodeId: n.id }); return; }
    st.runVar[c] += m.price;
    st.sources[n.id] = m.price;
    st.matSens[ref.id] = 1;
    return;
  }
  if (ref?.kind === "expense") {
    const x = canon.expenses[ref.id];
    if (!x) { st.missing.push({ code: "entity_disconnected", nodeId: n.id }); return; }
    const xc = cls(x.costClass);
    if (xc === "capex") { capex.push({ nodeId: n.id, amount: x.amount }); return; }
    if (x.costBehavior === "fixed") st.fixedPerPeriod[xc] += x.amount;
    else { st.runVar[xc] += x.amount; st.sources[n.id] = x.amount; }
    return;
  }
  if (n.params.costBehavior === "fixed") {
    if (n.params.fixedCostPerPeriod == null) { st.missing.push({ code: "missing_fixed_cost", nodeId: n.id }); return; }
    st.fixedPerPeriod[c] += n.params.fixedCostPerPeriod;
    return;
  }
  if (n.params.unitCost == null) { st.missing.push({ code: "missing_unit_cost", nodeId: n.id }); return; }
  st.runVar[c] += n.params.unitCost;
  st.sources[n.id] = n.params.unitCost;
}

export function computeGraphCosts(graph: Graph, canon: CanonicalData): GraphCostResult {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const costEdges = graph.edges.filter((e) => isCostEdge(e) && nodes.has(e.source) && nodes.has(e.target)
    && nodes.get(e.source)!.nodeType !== "group" && nodes.get(e.target)!.nodeType !== "group");
  const ids = graph.nodes.filter((n) => n.nodeType !== "group").map((n) => n.id);

  const cycles = findCycles(ids, costEdges);
  const unresolved = downstreamOf(cycles.flat(), costEdges);

  const result: GraphCostResult = { outputs: {}, nodeUnitCost: {}, nodeStatus: {}, capex: [], unallocated: [], cycles, issues: [] };
  cycles.forEach((c) => result.issues.push({ code: "cost_cycle", nodeId: c[0], params: { count: c.length } }));

  // Kahn topo order on the acyclic remainder
  const live = ids.filter((id) => !unresolved.has(id));
  const liveSet = new Set(live);
  const indeg = new Map(live.map((id) => [id, 0]));
  const liveEdges = costEdges.filter((e) => liveSet.has(e.source) && liveSet.has(e.target));
  liveEdges.forEach((e) => indeg.set(e.target, (indeg.get(e.target) ?? 0) + 1));
  const order: string[] = [];
  const q = live.filter((id) => indeg.get(id) === 0);
  while (q.length) {
    const v = q.shift()!; order.push(v);
    for (const e of liveEdges) if (e.source === v) { indeg.set(e.target, indeg.get(e.target)! - 1); if (indeg.get(e.target) === 0) q.push(e.target); }
  }

  const outCount = new Map<string, GEdge[]>();
  costEdges.forEach((e) => outCount.set(e.source, [...(outCount.get(e.source) ?? []), e]));

  const states = new Map<string, NodeState>();
  for (const id of order) {
    const n = nodes.get(id)!;
    const st: NodeState = { runVar: zv(), fixedPerPeriod: zv(), sources: {}, matSens: {}, transferred: 0, incremental: 0, goodOutput: 1, status: "ok", missing: [], warnings: [] };

    if (n.behavior === "cost_source") {
      resolveResource(n, canon, st, result.capex);
    } else {
      for (const e of liveEdges.filter((x) => x.target === id)) {
        const s = states.get(e.source)!;
        if (s.status !== "ok") {
          st.status = "incomplete";
          for (const m of s.missing) if (!st.missing.some((x) => x.code === m.code && x.nodeId === m.nodeId && x.edgeId === m.edgeId)) st.missing.push(m);
        }
        const siblings = outCount.get(e.source) ?? [];
        // fixed costs: explicit share, or 100% when there is exactly one consumer
        if (vsum(s.fixedPerPeriod) > 0) {
          const pct = e.allocationPct ?? (siblings.length === 1 ? 100 : null);
          if (pct == null) st.missing.push({ code: "allocation_missing", edgeId: e.id, nodeId: e.source });
          else addScaled(st.fixedPerPeriod, s.fixedPerPeriod, pct / 100);
        }
        const sRun = vsum(s.runVar);
        if (sRun > 0 || Object.keys(s.sources).length) {
          // batch split by share of the source run, or consumption by quantity of source units
          const k = e.allocationPct != null ? e.allocationPct / 100 : (e.quantity ?? 1) / (s.goodOutput || 1);
          if (e.allocationPct == null && e.quantity == null) st.warnings.push({ code: "quantity_assumed_1", edgeId: e.id });
          addScaled(st.runVar, s.runVar, k);
          addMap(st.sources, s.sources, k);
          addMap(st.matSens, s.matSens, k);
          st.transferred += sRun * k;
        }
      }
      const inc = n.params.incrementalCost;
      if (inc != null && inc !== 0) {
        const c = cls(n.params.costClass);
        if (c === "capex") result.capex.push({ nodeId: id, amount: inc });
        else { st.runVar[c] += inc; st.sources[id] = (st.sources[id] ?? 0) + inc; st.incremental += inc; }
      }
      const gross = n.params.grossOutput ?? 1;
      const yld = n.params.yieldRate ?? 100;
      if (!(gross > 0)) st.missing.push({ code: "invalid_gross_output", nodeId: id });
      if (!(yld > 0 && yld <= 100)) st.missing.push({ code: "invalid_yield", nodeId: id });
      st.goodOutput = gross > 0 && yld > 0 ? gross * (Math.min(yld, 100) / 100) : 1;
    }
    if (st.missing.length) st.status = "incomplete";
    // split shares leaving a node must not exceed 100%
    const splitSum = (outCount.get(id) ?? []).reduce((a, e) => a + (e.allocationPct ?? 0), 0);
    if (splitSum > 100.0001) { st.status = "unresolved"; st.missing.push({ code: "split_over_100", nodeId: id, params: { pct: Math.round(splitSum) } }); }
    states.set(id, st);
    result.nodeStatus[id] = st.status;
    result.nodeUnitCost[id] = st.status === "ok" ? vsum(st.runVar) / st.goodOutput : null;
    if (n.behavior === "cost_source" && vsum(st.fixedPerPeriod) > 0) {
      const used = (outCount.get(id) ?? []).reduce((a, e) => a + (e.allocationPct ?? ((outCount.get(id) ?? []).length === 1 ? 100 : 0)), 0);
      if (used < 100) result.unallocated.push({ nodeId: id, amount: vsum(st.fixedPerPeriod) * (1 - used / 100), pctUnallocated: 100 - used });
    }
    if (n.behavior === "cost_source" && !(outCount.get(id) ?? []).length && n.params.costClass !== "capex") {
      result.issues.push({ code: "resource_unused", nodeId: id });
    }
  }
  unresolved.forEach((id) => { result.nodeStatus[id] = "unresolved"; result.nodeUnitCost[id] = null; });

  // Outputs
  for (const n of graph.nodes) {
    if (!OUTPUT_TYPES.includes(n.nodeType)) continue;
    const st = states.get(n.id);
    const res: OutputCostResult = {
      nodeId: n.id, status: unresolved.has(n.id) ? "unresolved" : st?.status ?? "unresolved",
      perUnit: { variableCogs: 0, fixedCogs: 0, variableOpex: 0, fixedOpex: 0, acquisition: 0 },
      totalVariable: 0, fullAllocated: 0, transferredInput: 0, incremental: 0, downstreamVariableOpex: 0,
      sources: {}, materialSensitivity: {}, goodOutputPerRun: st?.goodOutput ?? 1,
      missing: st?.missing ?? [], warnings: [...(st?.warnings ?? [])],
    };
    if (unresolved.has(n.id)) res.missing = [{ code: "cost_cycle", nodeId: n.id }];
    if (st && !unresolved.has(n.id)) {
      const g = st.goodOutput || 1;
      res.perUnit.variableCogs = st.runVar.cogs / g;
      res.perUnit.variableOpex = st.runVar.opex / g;
      res.perUnit.acquisition = st.runVar.acquisition / g;
      res.transferredInput = st.transferred / g;
      res.incremental = st.incremental / g;
      addMap(res.sources, st.sources, 1 / g);
      addMap(res.materialSensitivity, st.matSens, 1 / g);
      // allocated fixed costs per unit need an explicit volume
      const fixed = vsum(st.fixedPerPeriod);
      if (fixed > 0) {
        const vol = n.params.plannedProduction ?? (n.entityRef?.kind === "product" ? canon.products[n.entityRef.id]?.quantity : null);
        if (vol && vol > 0) {
          res.perUnit.fixedCogs = st.fixedPerPeriod.cogs / vol;
          res.perUnit.fixedOpex = (st.fixedPerPeriod.opex + st.fixedPerPeriod.acquisition) / vol;
        } else res.warnings.push({ code: "fixed_without_volume", nodeId: n.id });
      }
      // downstream per-unit variable costs (delivery, commission…), weighted by path shares
      const weights = new Map<string, number>();
      const walk = (v: string, w: number, depth: number) => {
        if (depth > 50) return;
        for (const e of costEdges.filter((x) => x.source === v)) {
          const t = nodes.get(e.target)!;
          if (OUTPUT_TYPES.includes(t.nodeType) || unresolved.has(t.id)) continue;
          const k = e.allocationPct != null ? e.allocationPct / 100 : (e.quantity ?? 1);
          weights.set(t.id, (weights.get(t.id) ?? 0) + w * k);
          walk(t.id, w * k, depth + 1);
        }
      };
      walk(n.id, 1, 0);
      for (const [tid, w] of weights) {
        const t = nodes.get(tid)!;
        const inc = t.params.incrementalCost;
        if (inc == null || inc === 0) continue;
        const c = cls(t.params.costClass);
        if (c === "capex") continue;
        const amt = inc * w;
        if (c === "cogs") res.perUnit.variableCogs += amt;
        else if (c === "opex") { res.perUnit.variableOpex += amt; res.downstreamVariableOpex += amt; }
        else { res.perUnit.acquisition += amt; res.downstreamVariableOpex += amt; }
        res.sources[tid] = (res.sources[tid] ?? 0) + amt;
      }
      const p = res.perUnit;
      res.totalVariable = p.variableCogs + p.variableOpex + p.acquisition;
      res.fullAllocated = res.totalVariable + p.fixedCogs + p.fixedOpex;
    }
    result.outputs[n.id] = res;
  }
  return result;
}

// ---------- Unit economics helpers (product-level, analytical) ----------
export interface UnitEconomics { revenue: number; cogs: number; grossProfit: number; grossMarginPct: number | null; contribution: number; contributionPct: number | null }

/** Gross uses COGS only; contribution uses all variable costs. Nothing is deducted twice. */
export function unitEconomics(price: number, b: CostBreakdown): UnitEconomics {
  const cogs = b.variableCogs + b.fixedCogs;
  const variable = b.variableCogs + b.variableOpex + b.acquisition;
  const gross = price - cogs;
  const cm = price - variable;
  return {
    revenue: price, cogs, grossProfit: gross, contribution: cm,
    grossMarginPct: price > 0 ? (gross / price) * 100 : null,
    contributionPct: price > 0 ? (cm / price) * 100 : null,
  };
}

export type BreakEven = { kind: "units"; units: number } | { kind: "no_finite"; reason: "non_positive_margin" } | { kind: "missing_boundary" };

/** Product break-even needs an explicit fixed-cost boundary; never assigns all company fixed costs to one product. */
export function productBreakEven(fixedBoundary: number | null | undefined, contributionPerUnit: number): BreakEven {
  if (fixedBoundary == null) return { kind: "missing_boundary" };
  if (!(contributionPerUnit > 0)) return { kind: "no_finite", reason: "non_positive_margin" };
  return { kind: "units", units: Math.ceil(fixedBoundary / contributionPerUnit - 1e-9) };
}

// ---------- Production / sales / inventory (analytical; existing engine has no inventory accounting) ----------
export interface InventoryInput { opening: number; produced: number; sold: number; unitCost: number; price: number }
export interface InventoryResult { productionCost: number; revenue: number; cogs: number; closingUnits: number; closingValue: number; oversold: boolean }

export function inventoryFlow(i: InventoryInput): InventoryResult {
  const available = i.opening + i.produced;
  const sold = Math.min(i.sold, available);
  return {
    productionCost: i.produced * i.unitCost,
    revenue: sold * i.price,
    cogs: sold * i.unitCost,
    closingUnits: available - sold,
    closingValue: (available - sold) * i.unitCost,
    oversold: i.sold > available,
  };
}
