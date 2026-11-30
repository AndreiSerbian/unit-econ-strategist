import type { GEdge } from "./types";

export type AllocationState = "partial" | "full" | "over";
export interface AllocationSummary { resourceRef: string; totalPct: number; state: AllocationState; unallocatedPct: number; byMap: Record<string, number>; unitConflict: boolean }

/**
 * Project-level allocation of canonical resources across FINANCIALLY ACTIVE maps.
 * <100% valid (remainder unallocated), =100% full, >100% invalid.
 * Allocation is not a new expense: the canonical amount is never multiplied.
 */
export function summarizeAllocations(maps: { mapId: string; active: boolean; edges: GEdge[] }[]): AllocationSummary[] {
  const acc = new Map<string, AllocationSummary & { units: Set<string> }>();
  for (const m of maps) {
    if (!m.active) continue;
    for (const e of m.edges) {
      if (!e.resourceRef || e.allocationPct == null) continue;
      const s = acc.get(e.resourceRef) ?? { resourceRef: e.resourceRef, totalPct: 0, state: "partial" as AllocationState, unallocatedPct: 100, byMap: {}, unitConflict: false, units: new Set<string>() };
      s.totalPct += e.allocationPct;
      s.byMap[m.mapId] = (s.byMap[m.mapId] ?? 0) + e.allocationPct;
      if (e.unit) s.units.add(e.unit);
      acc.set(e.resourceRef, s);
    }
  }
  return [...acc.values()].map(({ units, ...s }) => {
    const t = Math.round(s.totalPct * 1e6) / 1e6;
    return { ...s, totalPct: t, state: t > 100 ? "over" : t === 100 ? "full" : "partial", unallocatedPct: Math.max(0, 100 - t), unitConflict: units.size > 1 };
  });
}

/** Amount assigned to each map — always sums to ≤ canonical amount. */
export function allocatedAmounts(canonicalAmount: number, s: AllocationSummary): Record<string, number> {
  return Object.fromEntries(Object.entries(s.byMap).map(([k, pct]) => [k, (canonicalAmount * pct) / 100]));
}
