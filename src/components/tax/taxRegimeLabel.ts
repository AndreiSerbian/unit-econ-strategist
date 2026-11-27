import type { Language } from "@/i18n/types";
import { taxT } from "@/i18n/taxRegime";
import { getPreset, type TaxProfileSnapshot } from "@/config/taxPresets";

export function taxRegimeLabel(snap: TaxProfileSnapshot | undefined, lang: Language, legacyRate: number): string {
  if (!snap || snap.sourceType === "legacy") return taxT(lang, "legacyLabel", { rate: snap?.config.rate ?? legacyRate ?? 0 });
  if (snap.sourceType === "preset" && snap.sourceId) {
    const p = getPreset(snap.sourceId);
    const country = taxT(lang, p?.meta.jurisdiction ?? "GENERIC");
    const year = p?.meta.effectiveFrom ? ` — ${p.meta.effectiveFrom.slice(0, 4)}` : "";
    return `${country} — ${taxT(lang, `p.${snap.sourceId}`)}${year}`;
  }
  return taxT(lang, "customLabel", { name: snap.name || `${snap.config.rate}%` });
}
