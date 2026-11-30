import type { GNode, GEdge, NodeType, EdgeType, NodeParams } from "./types";
import { NODE_SPEC } from "./nodeCatalog";

export type TemplateKind = "manufacturing" | "ecommerce" | "saas" | "services" | "marketplace" | "custom" | "bakery_demo";
export const TEMPLATE_KINDS: TemplateKind[] = ["manufacturing", "ecommerce", "saas", "services", "marketplace", "custom"];

export interface PositionedNode extends GNode { position: { x: number; y: number } }
export interface TemplateGraph { nodes: PositionedNode[]; edges: GEdge[] }

const uid = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

type NDef = [key: string, type: NodeType, label: string, col: number, row: number, params?: NodeParams];
type EDef = [from: string, to: string, type?: EdgeType, extra?: Partial<GEdge>];

function build(nodes: NDef[], edges: EDef[], labels: (k: string) => string): TemplateGraph {
  const ids = new Map<string, string>();
  const ns: PositionedNode[] = nodes.map(([key, type, label, col, row, params]) => {
    const id = uid(); ids.set(key, id);
    const spec = NODE_SPEC[type];
    return { id, nodeType: type, label: labels(label), behavior: spec.behavior, entityRef: null, params: { ...spec.defaults, ...(params ?? {}) }, position: { x: col * 240, y: row * 130 } };
  });
  const es: GEdge[] = edges.map(([a, b, type, extra]) => ({
    id: uid(), source: ids.get(a)!, target: ids.get(b)!, edgeType: type ?? "material",
    quantity: type === "information" || type === "feedback" || type === "financial" || type === "dependency" ? null : 1,
    ...(extra ?? {}),
  }));
  return { nodes: ns, edges: es };
}

/** Structure-only templates: no financial values are invented. */
export function buildTemplate(kind: TemplateKind, t: (k: string) => string): TemplateGraph {
  const L = (k: string) => t(`tpl.${k}`);
  switch (kind) {
    case "manufacturing":
      return build([
        ["sup", "supplier", "supplier", 0, 0], ["mat", "material", "rawMaterials", 1, 0], ["proc", "procurement", "procurement", 2, 0],
        ["lab", "labor", "labor", 2, 1.4], ["eq", "equipment", "equipment", 2, 2.4], ["en", "energy", "energy", 2, -1.2],
        ["prod", "production", "production", 3, 0], ["qc", "quality_control", "qualityControl", 4, 0], ["waste", "waste", "waste", 4, 1.4],
        ["out", "product", "finishedProduct", 5, 0], ["inv", "inventory", "inventory", 6, 0], ["dist", "distribution", "distribution", 7, 0],
        ["sales", "sales", "sales", 8, 0], ["cust", "customer", "finalConsumer", 9, 0],
      ], [
        ["sup", "mat"], ["mat", "proc"], ["proc", "prod"], ["lab", "prod", "resource"], ["eq", "prod", "resource"], ["en", "prod", "resource"],
        ["prod", "qc"], ["qc", "waste", "waste", { quantity: null }], ["qc", "out"], ["out", "inv"], ["inv", "dist"], ["dist", "sales"], ["sales", "cust"],
      ], L);
    case "ecommerce":
      return build([
        ["sup", "supplier", "supplier", 0, 0], ["proc", "procurement", "procurement", 1, 0], ["inv", "inventory", "inventory", 2, 0],
        ["out", "product", "product", 3, 0], ["order", "customer", "customerOrder", 3, -1.3], ["ful", "logistics", "orderFulfillment", 4, 0],
        ["pack", "packaging", "packaging", 5, 0], ["del", "distribution", "delivery", 6, 0], ["cust", "customer", "customer", 7, 0],
        ["ret", "returns", "returns", 8, 0.9], ["mkt", "marketing", "marketing", 6, -1.3],
      ], [
        ["sup", "proc"], ["proc", "inv"], ["inv", "out"], ["out", "ful"], ["order", "ful", "information"], ["ful", "pack"], ["pack", "del"],
        ["del", "cust"], ["cust", "ret", "waste", { quantity: null }], ["cust", "order", "feedback"], ["mkt", "cust", "information"],
      ], L);
    case "saas":
      return build([
        ["dev", "labor", "development", 0, 0, { costClass: "opex", costBehavior: "fixed" }], ["cloud", "infrastructure", "cloudApis", 0, 1.3, { costClass: "cogs", costBehavior: "variable" }],
        ["infra", "custom", "serviceInfrastructure", 1, 1.3], ["out", "digital_product", "digitalProduct", 2, 0.6],
        ["mkt", "marketing", "marketing", 2, -1], ["acq", "sales", "acquisition", 3, -1], ["sub", "revenue", "subscription", 4, -1],
        ["deliv", "custom", "serviceDelivery", 3, 0.6], ["sup", "support", "customerSupport", 4, 0.6], ["ret", "customer", "retentionChurn", 5, 0.6],
      ], [
        ["dev", "out", "dependency"], ["cloud", "infra", "resource"], ["infra", "out"], ["mkt", "acq", "information"], ["acq", "sub", "financial"],
        ["out", "deliv"], ["deliv", "sup"], ["sup", "ret"], ["ret", "sub", "feedback"],
      ], L);
    case "services":
      return build([
        ["hr", "labor", "humanResources", 0, 0], ["lead", "marketing", "leadGeneration", 1, -1], ["sales", "sales", "sales", 2, -1],
        ["plan", "custom", "projectPlanning", 2, 0], ["tools", "infrastructure", "toolsContractors", 2, 1.3], ["exec", "production", "serviceExecution", 3, 0],
        ["out", "service", "service", 4, 0], ["del", "distribution", "delivery", 5, 0], ["client", "customer", "client", 6, 0], ["sup", "support", "support", 7, 0],
      ], [
        ["hr", "exec", "resource"], ["lead", "sales", "information"], ["sales", "plan", "information"], ["plan", "exec"], ["tools", "exec", "resource"],
        ["exec", "out"], ["out", "del"], ["del", "client"], ["client", "sup", "information"],
      ], L);
    case "marketplace":
      return build([
        ["sa", "marketing", "sellerAcquisition", 0, -1], ["ba", "marketing", "buyerAcquisition", 0, 1], ["supply", "partner", "supply", 1, -1],
        ["demand", "customer_segment", "demand", 1, 1], ["platform", "infrastructure", "platform", 2, -1.8, { costClass: "cogs", costBehavior: "variable" }],
        ["match", "custom", "matching", 2, 0], ["tx", "service", "transaction", 3, 0], ["ful", "logistics", "fulfillment", 4, 0],
        ["parties", "customer", "buyerSeller", 5, 0], ["comm", "revenue", "platformCommission", 6, 0],
      ], [
        ["sa", "supply", "information"], ["ba", "demand", "information"], ["supply", "match", "dependency"], ["demand", "match", "dependency"],
        ["platform", "match", "resource"], ["match", "tx"], ["tx", "ful"], ["ful", "parties"], ["parties", "comm", "financial"],
      ], L);
    case "bakery_demo":
      return build([
        ["sup", "supplier", "demoFlourSupplier", 0, 0], ["flour", "material", "demoFlour", 1, 0, { unitCost: 10, unit: "kg", illustrative: true }],
        ["lab", "labor", "demoBakers", 1, 1.3, { unitCost: 2, illustrative: true }], ["en", "energy", "demoOven", 1, -1.3, { unitCost: 1, illustrative: true }],
        ["bake", "production", "demoBaking", 2, 0, { capacityPerHour: 80, demandPerHour: 70, illustrative: true }],
        ["pack", "packaging", "packaging", 3, 0, { incrementalCost: 1, capacityPerHour: 120, demandPerHour: 70, illustrative: true }],
        ["bread", "product", "demoBread", 4, 0, { illustrativePrice: 20, fixedCostBoundary: 4000, plannedProduction: 1000, modeledProduction: 1000, openingInventory: 0, illustrative: true }], ["del", "distribution", "demoStores", 5, 0, { incrementalCost: 2, costClass: "opex", illustrative: true }],
        ["sales", "sales", "demoCommission", 6, 0, { incrementalCost: 1, costClass: "opex", illustrative: true }], ["cust", "customer", "finalConsumer", 7, 0],
      ], [
        ["sup", "flour", "material", { quantity: null }], ["flour", "bake", "material", { quantity: 0.5, unit: "kg" }], ["lab", "bake", "resource"], ["en", "bake", "resource"],
        ["bake", "pack"], ["pack", "bread"], ["bread", "del"], ["del", "sales"], ["sales", "cust"],
      ], L);
    case "custom":
    default:
      return build([
        ["res", "material", "resources", 0, 0], ["proc", "custom", "processes", 1, 0], ["out", "product", "outputs", 2, 0],
        ["cust", "customer", "customers", 3, 0], ["rev", "revenue", "revenue", 4, 0],
      ], [["res", "proc"], ["proc", "out"], ["out", "cust"], ["cust", "rev", "financial"]], L);
  }
}

/** "Use demo as template": keep structure, drop all illustrative values. */
export function stripIllustrativeValues(g: TemplateGraph): TemplateGraph {
  const strip = { unitCost: null, incrementalCost: null, illustrativePrice: null, fixedCostBoundary: null, plannedProduction: null, modeledProduction: null, openingInventory: null, capacityPerHour: null, demandPerHour: null, fixedCostPerPeriod: null, illustrative: false };
  return { nodes: g.nodes.map((n) => ({ ...n, params: { ...n.params, ...strip } })), edges: g.edges.map((e) => ({ ...e })) };
}

export function businessTypeToTemplate(bt: string | null | undefined): TemplateKind {
  switch (bt) {
    case "production": return "manufacturing";
    case "ecommerce": case "distribution": return "ecommerce";
    case "saas": case "freemium": case "token_saas": return "saas";
    case "services": return "services";
    case "marketplace": case "sharing": return "marketplace";
    default: return "custom";
  }
}
