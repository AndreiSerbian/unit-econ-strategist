// Tax Strategy Engine — built-in modeling presets (reference only, not legal advice).
import { z } from "zod";

export const taxProfileConfigSchema = z.object({
  schemaVersion: z.literal(1),
  base: z.enum(["revenue", "profit"]),
  rate: z.number().min(0).max(100),
  revenueFloorRate: z.number().min(0).max(100).nullable().optional(),
  perEmployeeMonthlyFloor: z.number().min(0).nullable().optional(),
  payrollMode: z.enum(["separate", "included", "none"]),
  payrollRate: z.number().min(0).max(100).nullable(),
  salaryBasis: z.enum(["gross", "net", "employer_cost"]),
  fixedDuty: z.number().min(0),
  taxAdjustment: z.number(),
});
export type TaxProfileConfig = z.infer<typeof taxProfileConfigSchema>;

export type ReviewStatus = "verified_reference" | "requires_review" | "historical" | "generic";

export interface TaxPresetMeta {
  jurisdiction: "MD" | "RO" | "GENERIC" | "LEGACY" | "CUSTOM";
  effectiveFrom?: string;
  effectiveTo?: string;
  sourceCheckedAt?: string;
  reviewStatus: ReviewStatus;
  historical?: boolean;
}

export interface TaxPreset {
  id: string;
  /** Localized label key under taxRegime.presets.<id> */
  config: TaxProfileConfig;
  meta: TaxPresetMeta;
}

/** Immutable snapshot stored inside a project's DetailedExpenses. */
export interface TaxProfileSnapshot {
  snapshotId: string;
  sourceType: "preset" | "custom" | "legacy";
  sourceId?: string; // preset id or saved profile id
  name?: string; // custom display name
  config: TaxProfileConfig;
  meta: TaxPresetMeta;
  appliedAt: string;
}

const base = (c: Partial<TaxProfileConfig>): TaxProfileConfig => ({
  schemaVersion: 1,
  base: "profit",
  rate: 0,
  revenueFloorRate: null,
  perEmployeeMonthlyFloor: null,
  payrollMode: "none",
  payrollRate: null,
  salaryBasis: "gross",
  fixedDuty: 0,
  taxAdjustment: 0,
  ...c,
});

const CHECKED = "2026-11-27";

export const TAX_PRESETS: TaxPreset[] = [
  { id: "md_mitp_2026", config: base({ base: "revenue", rate: 7, perEmployeeMonthlyFloor: 5220, payrollMode: "included" }),
    meta: { jurisdiction: "MD", effectiveFrom: "2026-01-01", sourceCheckedAt: CHECKED, reviewStatus: "requires_review" } },
  { id: "md_ivao_2026", config: base({ base: "revenue", rate: 4, payrollMode: "separate", payrollRate: 24 }),
    meta: { jurisdiction: "MD", effectiveFrom: "2026-01-01", sourceCheckedAt: CHECKED, reviewStatus: "requires_review" } },
  { id: "md_general_2026", config: base({ base: "profit", rate: 12, payrollMode: "separate", payrollRate: 24 }),
    meta: { jurisdiction: "MD", effectiveFrom: "2026-01-01", sourceCheckedAt: CHECKED, reviewStatus: "requires_review" } },
  { id: "ro_micro_2026", config: base({ base: "revenue", rate: 1, payrollMode: "separate", payrollRate: 2.25 }),
    meta: { jurisdiction: "RO", effectiveFrom: "2026-01-01", sourceCheckedAt: CHECKED, reviewStatus: "requires_review" } },
  { id: "ro_micro_3_historical", config: base({ base: "revenue", rate: 3, payrollMode: "separate", payrollRate: 2.25 }),
    meta: { jurisdiction: "RO", effectiveTo: "2025-12-31", sourceCheckedAt: CHECKED, reviewStatus: "historical", historical: true } },
  { id: "ro_general_2026", config: base({ base: "profit", rate: 16, payrollMode: "separate", payrollRate: 2.25 }),
    meta: { jurisdiction: "RO", effectiveFrom: "2026-01-01", sourceCheckedAt: CHECKED, reviewStatus: "requires_review" } },
  { id: "generic_revenue_6", config: base({ base: "revenue", rate: 6 }), meta: { jurisdiction: "GENERIC", reviewStatus: "generic" } },
  { id: "generic_profit_15_floor_1", config: base({ base: "profit", rate: 15, revenueFloorRate: 1 }), meta: { jurisdiction: "GENERIC", reviewStatus: "generic" } },
  { id: "generic_profit_20", config: base({ base: "profit", rate: 20 }), meta: { jurisdiction: "GENERIC", reviewStatus: "generic" } },
  { id: "generic_zero", config: base({ base: "profit", rate: 0 }), meta: { jurisdiction: "GENERIC", reviewStatus: "generic" } },
];

export const getPreset = (id: string) => TAX_PRESETS.find((p) => p.id === id);

export const defaultCustomConfig = (): TaxProfileConfig => base({ base: "profit", rate: 15 });

/** Legacy profile reproducing the old "rate × max(0, profit)" behavior exactly. */
export function legacySnapshot(taxRate: number): TaxProfileSnapshot {
  return {
    snapshotId: "legacy",
    sourceType: "legacy",
    sourceId: "legacy_project_tax",
    config: base({ base: "profit", rate: Number.isFinite(taxRate) ? taxRate : 0 }),
    meta: { jurisdiction: "LEGACY", reviewStatus: "generic" },
    appliedAt: "legacy",
  };
}

export function snapshotFromPreset(p: TaxPreset): TaxProfileSnapshot {
  return {
    snapshotId: crypto.randomUUID(),
    sourceType: "preset",
    sourceId: p.id,
    config: { ...p.config },
    meta: { ...p.meta },
    appliedAt: new Date().toISOString(),
  };
}

export function snapshotFromCustom(config: TaxProfileConfig, name?: string, sourceId?: string): TaxProfileSnapshot {
  return {
    snapshotId: crypto.randomUUID(),
    sourceType: "custom",
    sourceId,
    name,
    config: { ...config },
    meta: { jurisdiction: "CUSTOM", reviewStatus: "generic" },
    appliedAt: new Date().toISOString(),
  };
}
