
## Taxes
- All automatic tax amounts are computed only by `resolveTaxes` in `src/utils/taxResolver.ts`; UI/Cash Flow consume the resulting `detailedExpenses.taxes`. Why: one tax source for profit, Cash Flow and scenarios.
- Projects store an immutable `taxProfileSnapshot`; saved `tax_profiles` rows are templates only. Projects without a snapshot keep the legacy rate×profit behavior so old numbers never change.
- Tax regime UI strings live in `src/i18n/taxRegime.ts` (RU/EN/RO). Why: keeps the feature self-contained.

## Business Flow Studio (Process Map tab)
- Dashboard has 8 tabs; "Process Map" sits right after "My Company". Why: PRD-agreed navigation.
- Process cost math lives only in `src/lib/process-flow/` (pure, tested in `src/test/processFlow.test.ts`); it never stores copies of canonical prices for linked nodes. Why: single source of truth.
- Approved process costs reach Metrics/Cash Flow/Summary only via `applyProcessCostSources` in Dashboard (`analyticsProducts`); editing UIs keep raw products. Why: one shared integration path, no writes of derived values into canonical fields.
- Process-derived cost is activated only through the `activate_process_cost_source` RPC (atomic, checks structure hash + canonical material prices) and replaces only reconciled components (unit COGS, optionally delivery). Why: no double counting, no stale overwrite.
- Invalid/stale process costs are surfaced as warnings with the last valid value flagged; never silently zero or silently revert. Demo maps can never be financially active (DB check).
- `src/test/__snapshots__/financialBaseline.test.ts.snap` is the Phase 0 baseline; never update it to hide unintended changes.
- Process Flow strings live in `src/i18n/processFlow.ts` (RU/EN/RO).
