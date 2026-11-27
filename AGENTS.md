
## Taxes
- All automatic tax amounts are computed only by `resolveTaxes` in `src/utils/taxResolver.ts`; UI/Cash Flow consume the resulting `detailedExpenses.taxes`. Why: one tax source for profit, Cash Flow and scenarios.
- Projects store an immutable `taxProfileSnapshot`; saved `tax_profiles` rows are templates only. Projects without a snapshot keep the legacy rate×profit behavior so old numbers never change.
- Tax regime UI strings live in `src/i18n/taxRegime.ts` (RU/EN/RO). Why: keeps the feature self-contained.
