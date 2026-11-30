import { createContext, useContext } from "react";
import type { GraphCostResult } from "@/lib/process-flow/types";
import type { LocalUtil } from "@/lib/process-flow/capacity";

export type ViewMode = "process" | "resource" | "cost" | "money" | "capacity" | "simulation";

export interface FlowCtx {
  tr: (k: string, v?: Record<string, string | number>) => string;
  view: ViewMode;
  costs: GraphCostResult | null;
  scenarioCosts: GraphCostResult | null;
  utilization: Record<string, LocalUtil>;
  highlight: Set<string> | null;
  issuesByNode: Record<string, number>;
  entityName: (kind: string, id: string) => string | null;
  currency: string;
  fmt: (n: number) => string;
  changedNodes: Set<string>;
  maxCostShare: number;
  toggleCollapse: (id: string) => void;
}

export const FlowContext = createContext<FlowCtx | null>(null);
export const useFlowCtx = () => {
  const c = useContext(FlowContext);
  if (!c) throw new Error("useFlowCtx must be used within FlowContext");
  return c;
};
