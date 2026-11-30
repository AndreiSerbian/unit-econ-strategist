import { describe, it, expect } from "vitest";
import type { Graph, GNode, GEdge, CanonicalData, NodeType } from "@/lib/process-flow/types";
import { NODE_SPEC, NODE_CATALOG } from "@/lib/process-flow/nodeCatalog";
import { computeGraphCosts, unitEconomics, productBreakEven, inventoryFlow } from "@/lib/process-flow/costEngine";
import { summarizeAllocations, allocatedAmounts } from "@/lib/process-flow/allocation";
import { throughputTo } from "@/lib/process-flow/capacity";
import { applyOverrides, PRICE_PARAM } from "@/lib/process-flow/scenario";
import { applyProcessCostSources } from "@/lib/process-flow/integration";
import { traceDependencies } from "@/lib/process-flow/trace";
import { structureHash } from "@/lib/process-flow/hash";
import { buildTemplate, stripIllustrativeValues, TEMPLATE_KINDS } from "@/lib/process-flow/templates";
import { validateGraph } from "@/lib/process-flow/validation";

const N = (id: string, nodeType: NodeType, params: GNode["params"] = {}, entityRef: GNode["entityRef"] = null): GNode =>
  ({ id, nodeType, label: id, behavior: NODE_SPEC[nodeType].behavior, params: { ...NODE_SPEC[nodeType].defaults, ...params }, entityRef });
const E = (source: string, target: string, extra: Partial<GEdge> = {}): GEdge =>
  ({ id: `${source}->${target}`, source, target, edgeType: "material", quantity: 1, ...extra });
const canon = (o: Partial<CanonicalData> = {}): CanonicalData => ({ materials: {}, products: {}, expenses: {}, ...o });
const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 4);

describe("node catalog", () => {
  it("has all 32 PRD node types", () => expect(NODE_CATALOG.length).toBe(32));
});

describe("cost engine", () => {
  it("resource consumption: 0.5 kg × 10 MDL = 5 MDL", () => {
    const g: Graph = { nodes: [N("flour", "material", { unitCost: 10 }), N("bake", "production"), N("bread", "product")],
      edges: [E("flour", "bake", { quantity: 0.5 }), E("bake", "bread")] };
    close(computeGraphCosts(g, canon()).outputs.bread.perUnit.variableCogs, 5);
  });

  it("linked material reads canonical price, not a graph copy", () => {
    const g: Graph = { nodes: [N("m", "material", { unitCost: 999 }, { kind: "material", id: "mat1" }), N("p", "product")], edges: [E("m", "p", { quantity: 2 })] };
    const r = computeGraphCosts(g, canon({ materials: { mat1: { name: "Flour", price: 10 } } }));
    close(r.outputs.p.perUnit.variableCogs, 20);
    expect(r.outputs.p.materialSensitivity.mat1).toBeCloseTo(2);
  });

  it("batch with yield: 1000 / (100 × 95%) = 10.5263 per good unit", () => {
    const g: Graph = { nodes: [N("r", "material", { unitCost: 1000 }), N("prod", "production", { grossOutput: 100, yieldRate: 95 }), N("p", "product")],
      edges: [E("r", "prod"), E("prod", "p")] };
    close(computeGraphCosts(g, canon()).outputs.p.perUnit.variableCogs, 10.526316);
  });

  it("split and merge transfers 100, never duplicates", () => {
    const g: Graph = { nodes: [N("a", "custom", { incrementalCost: 100 }), N("b", "custom"), N("c", "custom"), N("d", "product")],
      edges: [E("a", "b", { allocationPct: 60, quantity: null }), E("a", "c", { allocationPct: 40, quantity: null }), E("b", "d"), E("c", "d")] };
    const r = computeGraphCosts(g, canon());
    close(r.outputs.d.transferredInput, 100);
    close(r.outputs.d.perUnit.variableCogs, 100);
  });

  it("split over 100% is unresolved", () => {
    const g: Graph = { nodes: [N("a", "custom", { incrementalCost: 100 }), N("b", "product"), N("c", "product")],
      edges: [E("a", "b", { allocationPct: 70 }), E("a", "c", { allocationPct: 40 })] };
    expect(computeGraphCosts(g, canon()).nodeStatus.a).toBe("unresolved");
  });

  it("multi-output graph: each product gets only its own cost", () => {
    const g: Graph = { nodes: [
      N("m1", "material", { unitCost: 3 }), N("m2", "material", { unitCost: 5 }), N("m3", "material", { unitCost: 7 }),
      N("p1", "product"), N("p2", "product"), N("p3", "product")],
      edges: [E("m1", "p1"), E("m2", "p2"), E("m3", "p3")] };
    const r = computeGraphCosts(g, canon());
    expect([r.outputs.p1, r.outputs.p2, r.outputs.p3].map((o) => o.perUnit.variableCogs)).toEqual([3, 5, 7]);
  });

  it("cost cycle → unresolved, never recursive cost", () => {
    const g: Graph = { nodes: [N("a", "custom", { incrementalCost: 1 }), N("b", "custom"), N("p", "product")],
      edges: [E("a", "b"), E("b", "a"), E("b", "p")] };
    const r = computeGraphCosts(g, canon());
    expect(r.cycles.length).toBe(1);
    expect(r.outputs.p.status).toBe("unresolved");
  });

  it("information / feedback edges do not create cost cycles", () => {
    const g: Graph = { nodes: [N("a", "custom", { incrementalCost: 4 }), N("p", "product")],
      edges: [E("a", "p"), E("p", "a", { edgeType: "feedback" })] };
    const r = computeGraphCosts(g, canon());
    expect(r.cycles.length).toBe(0);
    close(r.outputs.p.perUnit.variableCogs, 4);
  });

  it("CAPEX stays out of variable cost", () => {
    const g: Graph = { nodes: [N("eq", "equipment", { fixedCostPerPeriod: 50000 }), N("m", "material", { unitCost: 2 }), N("prod", "production"), N("p", "product")],
      edges: [E("eq", "prod", { edgeType: "resource" }), E("m", "prod"), E("prod", "p")] };
    const r = computeGraphCosts(g, canon());
    close(r.outputs.p.totalVariable, 2);
    expect(r.capex[0].amount).toBe(50000);
  });

  it("fixed cost is allocated by share and volume, kept out of variable totals", () => {
    const g: Graph = { nodes: [N("sal", "expense", {}, { kind: "expense", id: "productionSalary" }), N("prod", "production"), N("p", "product", { plannedProduction: 1000 })],
      edges: [E("sal", "prod", { edgeType: "resource", allocationPct: 50, resourceRef: "expense:productionSalary" }), E("prod", "p")] };
    const r = computeGraphCosts(g, canon({ expenses: { productionSalary: { name: "Salary", amount: 12000, costClass: "cogs", costBehavior: "fixed" } } }));
    close(r.outputs.p.perUnit.fixedCogs, 6);
    close(r.outputs.p.totalVariable, 0);
    expect(r.unallocated[0].pctUnallocated).toBe(50);
  });

  it("deleted canonical resource → calculation incomplete (no zero)", () => {
    const g: Graph = { nodes: [N("m", "material", {}, { kind: "material", id: "gone" }), N("p", "product")], edges: [E("m", "p")] };
    const r = computeGraphCosts(g, canon());
    expect(r.outputs.p.status).not.toBe("ok");
    expect(r.outputs.p.missing.some((x) => x.code === "entity_disconnected")).toBe(true);
  });
});

describe("unit economics", () => {
  it("revenue 20, var COGS 9, var OPEX 3 → GP 11 (55%), CM 8 (40%)", () => {
    const u = unitEconomics(20, { variableCogs: 9, fixedCogs: 0, variableOpex: 3, fixedOpex: 0, acquisition: 0 });
    close(u.grossProfit, 11); close(u.grossMarginPct!, 55);
    close(u.contribution, 8); close(u.contributionPct!, 40);
  });

  it("engine classifies downstream delivery and commission as variable OPEX", () => {
    const g: Graph = { nodes: [N("m", "material", { unitCost: 5 }), N("prod", "production", { incrementalCost: 3 }), N("pack", "packaging", { incrementalCost: 1 }),
      N("p", "product"), N("del", "distribution", { incrementalCost: 2 }), N("com", "sales", { incrementalCost: 1 }), N("c", "customer")],
      edges: [E("m", "prod"), E("prod", "pack"), E("pack", "p"), E("p", "del"), E("del", "com"), E("com", "c")] };
    const o = computeGraphCosts(g, canon()).outputs.p;
    close(o.perUnit.variableCogs, 9); close(o.perUnit.variableOpex, 3); close(o.totalVariable, 12);
    const u = unitEconomics(20, o.perUnit);
    close(u.contribution, 8); close(u.contributionPct!, 40);
  });

  it("break-even rounds up, needs explicit boundary, no finite value at CM ≤ 0", () => {
    expect(productBreakEven(1000, 3)).toEqual({ kind: "units", units: 334 });
    expect(productBreakEven(null, 3)).toEqual({ kind: "missing_boundary" });
    expect(productBreakEven(1000, 0).kind).toBe("no_finite");
  });

  it("inventory: produced 1000, sold 700 at cost 10 / price 20", () => {
    expect(inventoryFlow({ opening: 0, produced: 1000, sold: 700, unitCost: 10, price: 20 })).toEqual({
      productionCost: 10000, revenue: 14000, cogs: 7000, closingUnits: 300, closingValue: 3000, oversold: false });
  });
});

describe("project-level allocation", () => {
  const e = (pct: number, ref = "expense:rent"): GEdge => ({ id: `${pct}-${Math.random()}`, source: "a", target: "b", edgeType: "resource", allocationPct: pct, resourceRef: ref });
  it("12 000 across three maps 50/30/20 keeps the company total at 12 000", () => {
    const [s] = summarizeAllocations([{ mapId: "A", active: true, edges: [e(50)] }, { mapId: "B", active: true, edges: [e(30)] }, { mapId: "C", active: true, edges: [e(20)] }]);
    expect(s.state).toBe("full");
    const amounts = allocatedAmounts(12000, s);
    expect(Object.values(amounts).reduce((a, b) => a + b, 0)).toBe(12000);
  });
  it("80% is valid with 20% unallocated", () => {
    const [s] = summarizeAllocations([{ mapId: "A", active: true, edges: [e(80)] }]);
    expect(s.state).toBe("partial"); expect(s.unallocatedPct).toBe(20);
  });
  it("120% is an error", () => {
    const [s] = summarizeAllocations([{ mapId: "A", active: true, edges: [e(70)] }, { mapId: "B", active: true, edges: [e(50)] }]);
    expect(s.state).toBe("over");
  });
  it("inactive (alternative) maps are not aggregated", () => {
    const [s] = summarizeAllocations([{ mapId: "A", active: true, edges: [e(70)] }, { mapId: "B", active: false, edges: [e(70)] }]);
    expect(s.totalPct).toBe(70);
  });
});

describe("capacity", () => {
  it("sequential chain → minimum stage", () => {
    const g: Graph = { nodes: [N("a", "production", { capacityPerHour: 100 }), N("b", "packaging", { capacityPerHour: 80 }), N("p", "product")], edges: [E("a", "b"), E("b", "p")] };
    expect(throughputTo(g, "p")).toEqual({ kind: "value", perHour: 80, bottleneckId: "b" });
  });
  it("independent parallel lines 80 + 60 = 140", () => {
    const g: Graph = { nodes: [N("l1", "production", { capacityPerHour: 80 }), N("l2", "production", { capacityPerHour: 60 }), N("p", "product")], edges: [E("l1", "p"), E("l2", "p")] };
    const r = throughputTo(g, "p");
    expect(r.kind === "value" && r.perHour).toBe(140);
  });
  it("parallel lines sharing equipment → unresolved", () => {
    const g: Graph = { nodes: [N("eq", "equipment"), N("l1", "production", { capacityPerHour: 80 }), N("l2", "production", { capacityPerHour: 60 }), N("p", "product")],
      edges: [E("eq", "l1", { edgeType: "resource" }), E("eq", "l2", { edgeType: "resource" }), E("l1", "p"), E("l2", "p")] };
    expect(throughputTo(g, "p").kind).toBe("unresolved");
  });
});

describe("scenario isolation", () => {
  it("material +20% in scenario A changes only the copy: CM 8 → 7 (35%)", () => {
    const g: Graph = { nodes: [N("m", "material", {}, { kind: "material", id: "flour" }), N("prod", "production", { incrementalCost: 3 }), N("pack", "packaging", { incrementalCost: 1 }),
      N("p", "product"), N("del", "distribution", { incrementalCost: 2 }), N("com", "sales", { incrementalCost: 1 })],
      edges: [E("m", "prod"), E("prod", "pack"), E("pack", "p"), E("p", "del"), E("del", "com")] };
    const base = canon({ materials: { flour: { name: "Flour", price: 5 } } });
    const before = JSON.stringify({ g, base });
    const a = applyOverrides(g, base, [{ targetKind: "node", targetId: "m", param: PRICE_PARAM, value: 6 }]);
    const b = applyOverrides(g, base, []);
    const ua = unitEconomics(20, computeGraphCosts(a.graph, a.canon).outputs.p.perUnit);
    const ub = unitEconomics(20, computeGraphCosts(b.graph, b.canon).outputs.p.perUnit);
    close(ua.contribution, 7); close(ua.contributionPct!, 35);
    close(ub.contribution, 8);
    expect(JSON.stringify({ g, base })).toBe(before);
  });
});

describe("shared integration path", () => {
  const products = [{ id: "p1", name: "Bread", cost: 9, logisticsToClientPerUnit: 2 }, { id: "p2", name: "Cake", cost: 50 }];
  const rev = { id: "r1", components: { replaced: { cost: 8 }, breakdown: { variableCogs: 8, fixedCogs: 0, variableOpex: 0, fixedOpex: 0, acquisition: 0 }, totalVariable: 8, fullAllocated: 8, existing: { cost: 9 } },
    sensitivities: [{ materialId: "flour", qtyPerUnit: 0.5, target: "cost" as const }], sourceInputs: { materials: { flour: 10 } } };

  it("projects without process sources are returned untouched (same reference)", () => {
    const r = applyProcessCostSources(products, [], {});
    expect(r.products).toBe(products);
  });
  it("replaces only reconciled components, keeps others", () => {
    const r = applyProcessCostSources(products, [{ productId: "p1", costSource: "process", status: "valid", revision: rev }], { flour: 10 });
    expect(r.products[0].cost).toBe(8);
    expect(r.products[0].logisticsToClientPerUnit).toBe(2);
    expect(r.products[1]).toBe(products[1]);
  });
  it("canonical price change inside approved structure auto-refreshes", () => {
    const r = applyProcessCostSources(products, [{ productId: "p1", costSource: "process", status: "valid", revision: rev }], { flour: 12 });
    expect(r.products[0].cost).toBe(9);
    expect(r.notices[0].state).toBe("auto_refreshed");
  });
  it("deleted required material → invalid with explicit notice, no silent fallback to existing cost", () => {
    const r = applyProcessCostSources(products, [{ productId: "p1", costSource: "process", status: "valid", revision: rev }], {});
    expect(r.products[0].processCostState).toBe("invalid");
    expect(r.products[0].cost).not.toBe(0);
    expect(r.notices).toEqual([{ productId: "p1", productName: "Bread", state: "invalid", reason: "material_deleted" }]);
  });
});

describe("trace, hash, templates, validation", () => {
  const g: Graph = { nodes: [N("m", "material", { unitCost: 1 }), N("prod", "production"), N("p", "product"), N("mkt", "marketing")],
    edges: [E("m", "prod"), E("prod", "p"), E("mkt", "p", { edgeType: "information" })] };
  it("upstream trace ignores information edges", () => {
    const t = traceDependencies(g, "p", "up");
    expect([...t.nodes].sort()).toEqual(["m", "p", "prod"]);
  });
  it("structure hash ignores values and positions, changes on allocation", () => {
    const h = structureHash(g);
    const g2 = structuredClone(g); g2.nodes[0].params.unitCost = 99; g2.edges[0].quantity = 7;
    expect(structureHash(g2)).toBe(h);
    g2.edges[0].allocationPct = 50;
    expect(structureHash(g2)).not.toBe(h);
  });
  it("every template builds and validates without errors", () => {
    for (const k of [...TEMPLATE_KINDS, "bakery_demo" as const]) {
      const tg = buildTemplate(k, (x) => x);
      expect(validateGraph(tg).filter((i) => i.severity === "error")).toEqual([]);
    }
  });
  it("demo-as-template drops illustrative values", () => {
    const tg = stripIllustrativeValues(buildTemplate("bakery_demo", (x) => x));
    expect(tg.nodes.every((n) => n.params.unitCost == null && n.params.incrementalCost == null)).toBe(true);
  });
  it("bakery demo reproduces the PRD illustration (CM 8 at price 20)", () => {
    const tg = buildTemplate("bakery_demo", (x) => x);
    const bread = tg.nodes.find((n) => n.nodeType === "product")!;
    const o = computeGraphCosts(tg, canon()).outputs[bread.id];
    close(o.totalVariable, 12);
    close(unitEconomics(20, o.perUnit).contribution, 8);
  });
});
