import type { NodeType, NodeCategory, FinancialBehavior, NodeParams, EdgeType } from "./types";

export interface NodeSpec {
  type: NodeType;
  category: NodeCategory;
  behavior: FinancialBehavior;
  icon: string; // lucide icon name
  defaults: NodeParams;
  /** advanced nodes are hidden by default in the library (progressive disclosure) */
  advanced?: boolean;
}

const s = (type: NodeType, category: NodeCategory, behavior: FinancialBehavior, icon: string, defaults: NodeParams = {}, advanced = false): NodeSpec =>
  ({ type, category, behavior, icon, defaults, advanced });

export const NODE_CATALOG: NodeSpec[] = [
  s("supplier", "external", "reference", "Factory"),
  s("partner", "external", "reference", "Handshake", {}, true),
  s("material", "material", "cost_source", "Boxes", { costClass: "cogs", costBehavior: "variable" }),
  s("component", "material", "cost_source", "Puzzle", { costClass: "cogs", costBehavior: "variable" }),
  s("labor", "operational", "cost_source", "Users", { costClass: "cogs", costBehavior: "variable" }),
  s("equipment", "operational", "cost_source", "Cog", { costClass: "capex", costBehavior: "fixed" }),
  s("energy", "operational", "cost_source", "Zap", { costClass: "cogs", costBehavior: "variable" }),
  s("infrastructure", "operational", "cost_source", "Server", { costClass: "opex", costBehavior: "fixed" }),
  s("capital", "operational", "reference", "Landmark", {}, true),
  s("procurement", "process", "transformation", "ShoppingCart", { costClass: "cogs", grossOutput: 1, yieldRate: 100 }),
  s("production", "process", "transformation", "Hammer", { costClass: "cogs", grossOutput: 1, yieldRate: 100 }),
  s("assembly", "process", "transformation", "Wrench", { costClass: "cogs", grossOutput: 1, yieldRate: 100 }, true),
  s("quality_control", "process", "transformation", "ShieldCheck", { costClass: "cogs", grossOutput: 1, yieldRate: 100 }),
  s("packaging", "process", "transformation", "Package", { costClass: "cogs", grossOutput: 1, yieldRate: 100 }),
  s("inventory", "process", "transformation", "Warehouse", { costClass: "cogs", grossOutput: 1, yieldRate: 100 }),
  s("logistics", "process", "transformation", "Truck", { costClass: "opex", grossOutput: 1, yieldRate: 100 }),
  s("product", "output", "output", "PackageCheck"),
  s("service", "output", "output", "Briefcase"),
  s("digital_product", "output", "output", "MonitorSmartphone"),
  s("marketing", "commercial", "transformation", "Megaphone", { costClass: "acquisition" }),
  s("sales", "commercial", "transformation", "BadgeDollarSign", { costClass: "opex" }),
  s("distribution", "commercial", "transformation", "Network", { costClass: "opex" }),
  s("customer", "output", "reference", "User"),
  s("customer_segment", "output", "reference", "UsersRound", {}, true),
  s("support", "commercial", "transformation", "Headphones", { costClass: "opex" }),
  s("revenue", "output", "revenue_source", "Coins"),
  s("expense", "operational", "cost_source", "Receipt", { costClass: "opex", costBehavior: "fixed" }),
  s("waste", "loss", "reference", "Trash2"),
  s("returns", "loss", "reference", "Undo2", {}, true),
  s("decision", "structural", "structural", "GitBranch", {}, true),
  s("custom", "process", "transformation", "Shapes", { costClass: "cogs", grossOutput: 1, yieldRate: 100 }),
  s("group", "structural", "structural", "Group"),
];

export const NODE_SPEC: Record<NodeType, NodeSpec> = Object.fromEntries(NODE_CATALOG.map((n) => [n.type, n])) as Record<NodeType, NodeSpec>;

export const CATEGORY_ORDER: NodeCategory[] = ["external", "material", "operational", "process", "commercial", "output", "loss", "structural"];

/** Semantic token name per category (defined in index.css). Colours are always paired with icon + label. */
export const CATEGORY_TOKEN: Record<NodeCategory, string> = {
  external: "--flow-external", material: "--flow-material", operational: "--flow-operational", process: "--flow-process",
  commercial: "--flow-commercial", output: "--flow-output", loss: "--flow-loss", structural: "--flow-structural",
};

export const EDGE_TOKEN: Record<EdgeType, { token: string; dashed: boolean }> = {
  material: { token: "--flow-external", dashed: false },
  resource: { token: "--flow-operational", dashed: false },
  information: { token: "--flow-process", dashed: false },
  financial: { token: "--flow-output", dashed: false },
  waste: { token: "--flow-loss", dashed: false },
  dependency: { token: "--muted-foreground", dashed: true },
  feedback: { token: "--flow-process", dashed: true },
};

export const EDGE_TYPES: EdgeType[] = ["material", "resource", "information", "financial", "waste", "dependency", "feedback"];
/** Only these edges carry cost through the propagation graph. */
export const COST_EDGE_TYPES: EdgeType[] = ["material", "resource"];

export const OUTPUT_TYPES: NodeType[] = ["product", "service", "digital_product"];

/** Suggests an edge type for a new connection based on node categories. */
export function suggestEdgeType(src: NodeSpec | undefined, tgt: NodeSpec | undefined): EdgeType {
  if (!src || !tgt) return "dependency";
  if (tgt.type === "waste" || tgt.type === "returns") return "waste";
  if (src.type === "revenue" || tgt.type === "revenue") return "financial";
  if (src.category === "operational") return "resource";
  if (src.category === "material" || src.category === "process" || src.category === "external") return "material";
  if (src.category === "output" && tgt.category === "commercial") return "material";
  if (src.category === "commercial" && tgt.type === "customer") return "material";
  if (tgt.category === "commercial" && src.category === "commercial") return "information";
  return "dependency";
}

export type ConnectionCheck = { ok: true } | { ok: false; code: string };

/** Structural connection rules. Visual cycles are allowed; cost cycles are flagged by the engine. */
export function checkConnection(srcType: NodeType, tgtType: NodeType, edgeType: EdgeType, sameNode: boolean): ConnectionCheck {
  if (sameNode) return { ok: false, code: "self_loop" };
  if (srcType === "group" || tgtType === "group") return { ok: false, code: "group_edge" };
  if (edgeType === "resource" && NODE_SPEC[srcType].behavior !== "cost_source") return { ok: false, code: "resource_from_non_resource" };
  if (edgeType === "financial" && !["revenue", "customer", "customer_segment", "sales", "product", "service", "digital_product", "expense", "supplier", "partner", "capital"].includes(srcType)) {
    return { ok: false, code: "financial_from_operational" };
  }
  return { ok: true };
}
