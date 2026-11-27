import { describe, it, expect } from "vitest";
import { resolveTaxes, resolveMonthlyEmployeeFloorTax } from "@/utils/taxResolver";
import { getPreset, legacySnapshot } from "@/config/taxPresets";

const inp = (o: Partial<Parameters<typeof resolveTaxes>[1]> = {}) => ({
  revenue: 100000, operatingCosts: 60000, payroll: 20000, employeeCount: 2, monthsInPeriod: 1, ...o,
});

describe("taxResolver", () => {
  it("legacy profile equals old rate × max(0, profit)", () => {
    const r = resolveTaxes(legacySnapshot(15).config, inp({ payroll: 0 }));
    expect(r.total).toBe(6000);
  });

  it("Moldova general: 24% payroll then 12% of profit", () => {
    const r = resolveTaxes(getPreset("md_general_2026")!.config, inp());
    expect(r.payrollContribution).toBe(4800);
    expect(r.ebt).toBe(35200);
    expect(r.mainTax).toBe(4224);
    expect(r.total).toBe(9024);
  });

  it("IT Park: 7% of revenue when above employee floor", () => {
    const r = resolveTaxes(getPreset("md_mitp_2026")!.config, inp({ employeeCount: 1 }));
    expect(r.mainTax).toBe(7000);
    expect(r.payrollContribution).toBe(0);
  });

  it("IT Park: employee floor 5220 per employee per month applies", () => {
    const r = resolveTaxes(getPreset("md_mitp_2026")!.config, inp({ revenue: 50000, employeeCount: 3, monthsInPeriod: 3 }));
    expect(r.mainTax).toBe(5220 * 3 * 3);
    expect(r.minimumApplied).toBe("employee_floor");
  });

  it("IT Park annual aggregation is monthly sum, not max of annual totals", () => {
    const months = [...Array(12)].map((_, i) => ({ revenue: i < 6 ? 20000 : 200000, employees: 2 }));
    // first 6 months floor 10440, last 6 months 14000
    expect(resolveMonthlyEmployeeFloorTax(7, 5220, months)).toBe(6 * 10440 + 6 * 14000);
  });

  it("IT Park without employee count warns instead of assuming zero", () => {
    const r = resolveTaxes(getPreset("md_mitp_2026")!.config, inp({ employeeCount: null }));
    expect(r.warnings).toContain("unknown_employee_count");
  });

  it("revenue floor: 15% profit with 1% revenue minimum", () => {
    const r = resolveTaxes(getPreset("generic_profit_15_floor_1")!.config, inp({ operatingCosts: 99000, payroll: 0 }));
    expect(r.mainTax).toBe(1000);
    expect(r.minimumApplied).toBe("revenue_floor");
  });

  it("loss gives zero profit tax", () => {
    const r = resolveTaxes(getPreset("generic_profit_20")!.config, inp({ operatingCosts: 150000 }));
    expect(r.mainTax).toBe(0);
  });

  it("fixed duty is added and deducted before profit tax", () => {
    const cfg = { ...getPreset("generic_profit_20")!.config, fixedDuty: 1000 };
    const r = resolveTaxes(cfg, inp({ payroll: 0 }));
    expect(r.mainTax).toBe(7800);
    expect(r.total).toBe(8800);
  });

  it("net salaries block automatic contributions", () => {
    const cfg = { ...getPreset("md_general_2026")!.config, salaryBasis: "net" as const };
    const r = resolveTaxes(cfg, inp());
    expect(r.payrollContribution).toBe(0);
    expect(r.warnings).toContain("salary_basis_net_requires_conversion");
  });
});
