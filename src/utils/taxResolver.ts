// Tax Strategy Engine — the ONLY place where modeled taxes are calculated.
// Pure function. VAT is out of scope (handled in duties).
import type { TaxProfileConfig, TaxPresetMeta } from "@/config/taxPresets";

export type TaxWarning =
  | "unknown_employee_count"
  | "unknown_payroll"
  | "salary_basis_net_requires_conversion"
  | "salary_already_includes_employer_contributions"
  | "profile_requires_review"
  | "historical_preset"
  | "eligibility_not_verified"
  | "manual_tax_not_scenario_sensitive";

export interface TaxInputs {
  revenue: number; // recognized revenue for the period (marketplace: platform revenue, not GMV)
  operatingCosts: number; // fixed + variable costs, excluding taxes
  payroll: number; // salaries in the period, in the basis declared by the profile
  employeeCount: number | null; // null = unknown
  monthsInPeriod: number; // ≥1
}

export interface TaxResult {
  mainTax: number;
  minimumApplied: "none" | "revenue_floor" | "employee_floor";
  payrollContribution: number;
  fixedDuty: number;
  total: number;
  ebt: number;
  netProfit: number;
  effectiveRate: number; // total / revenue, 0..1
  warnings: TaxWarning[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function resolveTaxes(config: TaxProfileConfig, inputs: TaxInputs, meta?: TaxPresetMeta): TaxResult {
  const warnings: TaxWarning[] = [];
  const revenue = Math.max(0, inputs.revenue || 0);
  const months = Math.max(1, inputs.monthsInPeriod || 1);
  const payroll = Math.max(0, inputs.payroll || 0);

  let payrollContribution = 0;
  if (config.payrollMode === "separate") {
    if (config.salaryBasis === "net") warnings.push("salary_basis_net_requires_conversion");
    else if (config.salaryBasis === "employer_cost") warnings.push("salary_already_includes_employer_contributions");
    else {
      if (payroll === 0) warnings.push("unknown_payroll");
      payrollContribution = payroll * ((config.payrollRate ?? 0) / 100);
    }
  }

  const fixedDuty = Math.max(0, config.fixedDuty || 0);
  const ebt = revenue - (inputs.operatingCosts || 0) - payrollContribution - fixedDuty + (config.taxAdjustment || 0);

  let mainTax = config.base === "revenue" ? revenue * (config.rate / 100) : Math.max(0, ebt) * (config.rate / 100);
  let minimumApplied: TaxResult["minimumApplied"] = "none";

  if (config.revenueFloorRate) {
    const floor = revenue * (config.revenueFloorRate / 100);
    if (floor > mainTax) { mainTax = floor; minimumApplied = "revenue_floor"; }
  }
  if (config.perEmployeeMonthlyFloor) {
    if (inputs.employeeCount == null) warnings.push("unknown_employee_count");
    else {
      // Uniform months: Σ_t max(rate·R/m, f·e) == max(rate·R, f·e·m)
      const floor = config.perEmployeeMonthlyFloor * inputs.employeeCount * months;
      if (floor > mainTax) { mainTax = floor; minimumApplied = "employee_floor"; }
    }
  }

  if (meta?.reviewStatus === "requires_review") warnings.push("profile_requires_review", "eligibility_not_verified");
  if (meta?.historical) warnings.push("historical_preset");

  const total = mainTax + payrollContribution + fixedDuty;
  return {
    mainTax: r2(mainTax),
    minimumApplied,
    payrollContribution: r2(payrollContribution),
    fixedDuty: r2(fixedDuty),
    total: r2(total),
    ebt: r2(ebt),
    netProfit: r2(ebt - mainTax),
    effectiveRate: revenue > 0 ? total / revenue : 0,
    warnings,
  };
}

/** Annual MITP from monthly data: Σ max(rate·R_t, floor·E_t). Never max over annual totals. */
export function resolveMonthlyEmployeeFloorTax(rate: number, floorPerEmployee: number, months: { revenue: number; employees: number }[]): number {
  return r2(months.reduce((s, m) => s + Math.max((rate / 100) * m.revenue, floorPerEmployee * m.employees), 0));
}
