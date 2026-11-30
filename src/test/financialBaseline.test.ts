// Phase 0 baseline — locks current financial outputs for projects that have
// NOT activated process-derived costs. Never update these snapshots to hide
// an unintended change.
import { describe, it, expect } from "vitest";
import * as M from "@/utils/metricsCalculations";
import { ecommerceAdapter, expensesAdapter } from "@/components/cashflow-timeline/adapters";
import { resolveRevenue } from "@/utils/revenueResolver";

const metrics: any = {
  revenue: 200000, totalClients: 400, newClients: 120, returningClients: 280,
  conversionRate: 4, avgCheck: 500, fixedCosts: 60000, variableCosts: 70000, marketingCosts: 24000,
  customerLifetimeMonths: 18, purchaseFrequency: 1.4,
};

const products = [
  { id: "p1", name: "Bread", price: 20, cost: 9, quantity: 1000, logisticsToClientPerUnit: 2 },
  { id: "p2", name: "Cake", price: 120, cost: 55, quantity: 150, logisticsToClientPerUnit: 5 },
];

describe("Phase 0 financial baseline", () => {
  it("metrics calculations", () => {
    expect({
      cac: M.calculateCAC(metrics), cpl: M.calculateCPL(metrics), breakeven: M.calculateBreakeven(metrics),
      profit: M.calculateProfit(metrics), margin: M.calculateProfitMargin(metrics),
      ltv: M.calculateLTV(metrics), ltvCac: M.calculateLTVCACRatio(metrics),
      payback: M.calculatePaybackPeriod(metrics), cm: M.getContributionMarginPct(metrics),
      netVar: M.getNetVariableCosts(metrics), acq: M.getAcquisitionSpend(metrics),
    }).toMatchSnapshot();
  });

  it("ecommerce cash flow adapter", () => {
    expect(ecommerceAdapter({
      products, channels: [{ id: "c1", name: "Shop", commissionPercent: 5, returnRatePercent: 2, paymentDelayDays: 30 }],
      productChannelAllocations: [], horizonPeriods: 3, planningPeriod: "month",
    } as any)).toMatchSnapshot();
  });

  it("expenses adapter", () => {
    expect(expensesAdapter({ fixedCosts: { salaries: 30000, rent: 10000, other: 5000 }, variableMarketing: 8000, taxes: 4000, horizonPeriods: 2 })).toMatchSnapshot();
  });

  it("revenue resolver (product-based)", () => {
    expect(resolveRevenue({ businessType: "ecommerce", products, currentMetrics: { revenue: 0 } } as any)).toMatchSnapshot();
  });
});
