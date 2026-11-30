// Business Flow Studio — pure domain types (no React, no Supabase).

export type NodeCategory = "external" | "material" | "operational" | "process" | "commercial" | "output" | "loss" | "structural";
export type FinancialBehavior = "reference" | "cost_source" | "transformation" | "output" | "revenue_source" | "structural";
export type EdgeType = "material" | "resource" | "information" | "financial" | "waste" | "dependency" | "feedback";
export type CostClass = "cogs" | "opex" | "acquisition" | "capex";
export type CostBehavior = "variable" | "fixed";

export type NodeType =
  | "supplier" | "partner" | "material" | "component" | "labor" | "equipment" | "energy" | "infrastructure" | "capital"
  | "procurement" | "production" | "assembly" | "quality_control" | "packaging" | "inventory" | "logistics"
  | "product" | "service" | "digital_product"
  | "marketing" | "sales" | "distribution" | "customer" | "customer_segment" | "support"
  | "revenue" | "expense" | "waste" | "returns" | "decision" | "custom" | "group";

export interface EntityRef {
  kind: "product" | "material" | "channel" | "expense";
  id: string;
}

/** Graph-owned operational parameters. Canonical prices are NEVER stored here for linked nodes. */
export interface NodeParams {
  /** Unit cost of an UNLINKED resource (graph-owned process parameter). Ignored when linked. */
  unitCost?: number | null;
  unit?: string | null;
  costClass?: CostClass;
  costBehavior?: CostBehavior;
  /** Incremental variable cost added by a process per run. */
  incrementalCost?: number | null;
  /** Fixed cost per period of an unlinked fixed resource. */
  fixedCostPerPeriod?: number | null;
  /** Gross output units per run (default 1). */
  grossOutput?: number | null;
  /** Yield, % (default 100). */
  yieldRate?: number | null;
  capacityPerHour?: number | null;
  demandPerHour?: number | null;
  /** Planned production in good units per period (spreads allocated fixed cost). */
  plannedProduction?: number | null;
  /** Modeled production per period (inventory analysis only). */
  modeledProduction?: number | null;
  openingInventory?: number | null;
  /** Explicit product-specific fixed-cost boundary per period, for product break-even. */
  fixedCostBoundary?: number | null;
  collapsed?: boolean;
  illustrative?: boolean;
  note?: string | null;
  /** Demo maps only: illustrative selling price (never used for real projects). */
  illustrativePrice?: number | null;
}

export interface GNode {
  id: string;
  nodeType: NodeType;
  label: string;
  behavior: FinancialBehavior;
  entityRef?: EntityRef | null;
  params: NodeParams;
  parentId?: string | null;
}

export interface GEdge {
  id: string;
  source: string;
  target: string;
  edgeType: EdgeType;
  /** Units of source consumed per run of target (default 1). */
  quantity?: number | null;
  unit?: string | null;
  /** Share of the source's cost transferred along this edge, %. */
  allocationPct?: number | null;
  /** Canonical resource key for project-level allocation, e.g. "expense:productionSalary". */
  resourceRef?: string | null;
  paymentDelayDays?: number | null;
  label?: string | null;
}

export interface Graph { nodes: GNode[]; edges: GEdge[] }

/** Canonical company data the graph may reference (read-only for the engine). */
export interface CanonicalData {
  materials: Record<string, { name: string; price: number; unit?: string | null }>;
  products: Record<string, { name: string; price: number; cost: number; quantity: number; logisticsToClientPerUnit?: number }>;
  expenses: Record<string, { name: string; amount: number; costClass: CostClass; costBehavior: CostBehavior }>;
}

export interface CostBreakdown {
  variableCogs: number;
  fixedCogs: number;
  variableOpex: number;
  fixedOpex: number;
  acquisition: number;
}

export type CalcStatus = "ok" | "incomplete" | "unresolved";

export interface CostIssue { code: string; nodeId?: string; edgeId?: string; params?: Record<string, string | number> }

export interface OutputCostResult {
  nodeId: string;
  status: CalcStatus;
  /** Per good output unit. */
  perUnit: CostBreakdown;
  totalVariable: number;
  fullAllocated: number;
  transferredInput: number;
  incremental: number;
  downstreamVariableOpex: number;
  /** contribution per unit by source node id (variable only). */
  sources: Record<string, number>;
  /** per-unit sensitivity to canonical material price: qty of material per good unit, by class. */
  materialSensitivity: Record<string, number>;
  goodOutputPerRun: number;
  missing: CostIssue[];
  warnings: CostIssue[];
}

export interface GraphCostResult {
  outputs: Record<string, OutputCostResult>;
  nodeUnitCost: Record<string, number | null>;
  nodeStatus: Record<string, CalcStatus>;
  capex: { nodeId: string; amount: number | null }[];
  unallocated: { nodeId: string; amount: number; pctUnallocated: number }[];
  cycles: string[][];
  issues: CostIssue[];
}

export const ZERO_BREAKDOWN: CostBreakdown = { variableCogs: 0, fixedCogs: 0, variableOpex: 0, fixedOpex: 0, acquisition: 0 };
