import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { NumericInput } from "@/components/ui/numeric-input";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { AlertTriangle, ChevronDown, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useTranslation } from "@/i18n/useTranslation";
import { taxT } from "@/i18n/taxRegime";
import {
  TAX_PRESETS, defaultCustomConfig, getPreset, snapshotFromCustom, snapshotFromPreset,
  type TaxProfileConfig, type TaxProfileSnapshot,
} from "@/config/taxPresets";
import { resolveTaxes } from "@/utils/taxResolver";
import { useAuth } from "@/hooks/useAuth";
import { useTaxProfiles } from "@/hooks/useTaxProfiles";

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  current?: TaxProfileSnapshot;
  revenue: number;
  operatingCosts: number;
  payroll: number;
  employeeCount: number | null;
  monthsInPeriod: number;
  currency: string;
  onApply: (snap: TaxProfileSnapshot, employeeCount: number | null, monthsInPeriod: number) => void;
}

const COUNTRIES = ["MD", "RO", "GENERIC"] as const;

export function TaxRegimeDialog(p: Props) {
  const { language } = useTranslation();
  const tt = (k: string, v?: Record<string, string | number>) => taxT(language, k, v);
  const { user } = useAuth();
  const { list, save, remove } = useTaxProfiles(user?.id);

  const initialPreset = p.current?.sourceType === "preset" ? getPreset(p.current.sourceId || "") : undefined;
  const [tab, setTab] = useState<"preset" | "custom">(p.current?.sourceType === "custom" ? "custom" : "preset");
  const [country, setCountry] = useState<string>(initialPreset?.meta.jurisdiction ?? "MD");
  const [presetId, setPresetId] = useState<string>(initialPreset?.id ?? "md_mitp_2026");
  const [custom, setCustom] = useState<TaxProfileConfig>(p.current?.sourceType === "custom" ? p.current.config : defaultCustomConfig());
  const [customName, setCustomName] = useState(p.current?.sourceType === "custom" ? p.current.name ?? "" : "");
  const [employees, setEmployees] = useState<number | null>(p.employeeCount);
  const [months, setMonths] = useState<number>(p.monthsInPeriod || 1);

  useEffect(() => { if (p.open) { setEmployees(p.employeeCount); setMonths(p.monthsInPeriod || 1); } }, [p.open, p.employeeCount, p.monthsInPeriod]);

  const preset = getPreset(presetId);
  const config = tab === "preset" ? preset?.config : custom;
  const meta = tab === "preset" ? preset?.meta : undefined;

  const result = useMemo(() => config ? resolveTaxes(config, {
    revenue: p.revenue, operatingCosts: p.operatingCosts, payroll: p.payroll, employeeCount: employees, monthsInPeriod: months,
  }, meta) : null, [config, meta, p.revenue, p.operatingCosts, p.payroll, employees, months]);

  const fmt = (n: number) => `${Math.round(n).toLocaleString(language === "en" ? "en-US" : language === "ro" ? "ro-RO" : "ru-RU")} ${p.currency}`;
  const set = (patch: Partial<TaxProfileConfig>) => setCustom((c) => ({ ...c, ...patch }));
  const needsEmployees = !!config?.perEmployeeMonthlyFloor;

  const apply = () => {
    if (!config) return;
    const snap = tab === "preset" && preset ? snapshotFromPreset(preset) : snapshotFromCustom(custom, customName.trim() || undefined);
    p.onApply(snap, employees, months);
    toast.success(tt("appliedToast"));
    p.onOpenChange(false);
  };

  const saveTemplate = async () => {
    const name = customName.trim();
    if (!name) return;
    try { await save.mutateAsync({ name, config: custom }); toast.success(tt("savedToast")); }
    catch (e: any) { toast.error(e.message); }
  };

  return (
    <Dialog open={p.open} onOpenChange={p.onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{tt("title")}</DialogTitle>
          <DialogDescription>{tt("description")}</DialogDescription>
        </DialogHeader>

        <Tabs value={tab} onValueChange={(v) => setTab(v as any)}>
          <TabsList className="grid grid-cols-2 w-full">
            <TabsTrigger value="preset">{tt("tabPreset")}</TabsTrigger>
            <TabsTrigger value="custom">{tt("tabCustom")}</TabsTrigger>
          </TabsList>

          <TabsContent value="preset" className="space-y-3 pt-3">
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>{tt("country")}</Label>
                <Select value={country} onValueChange={(c) => { setCountry(c); const first = TAX_PRESETS.find((x) => x.meta.jurisdiction === c); if (first) setPresetId(first.id); }}>
                  <SelectTrigger aria-label={tt("country")}><SelectValue /></SelectTrigger>
                  <SelectContent>{COUNTRIES.map((c) => <SelectItem key={c} value={c}>{tt(c)}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>{tt("regime")}</Label>
                <Select value={presetId} onValueChange={setPresetId}>
                  <SelectTrigger aria-label={tt("regime")}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {TAX_PRESETS.filter((x) => x.meta.jurisdiction === country).map((x) => (
                      <SelectItem key={x.id} value={x.id}>{tt(`p.${x.id}`)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {preset && (
              <div className="flex flex-wrap gap-2 text-xs text-muted-foreground items-center">
                {preset.meta.historical && <Badge variant="destructive">{tt("historicalBadge")}</Badge>}
                {preset.meta.reviewStatus === "requires_review" && <Badge variant="outline">{tt("reviewBadge")}</Badge>}
                {preset.meta.effectiveFrom && <span>{tt("effectiveFrom")}: {preset.meta.effectiveFrom}</span>}
                {preset.meta.sourceCheckedAt && <span>· {tt("checked")}: {preset.meta.sourceCheckedAt}</span>}
              </div>
            )}
            <p className="text-xs text-muted-foreground">{tt("disclaimer")}</p>
          </TabsContent>

          <TabsContent value="custom" className="space-y-3 pt-3">
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>{tt("base")}</Label>
                <Select value={custom.base} onValueChange={(v) => set({ base: v as any })}>
                  <SelectTrigger aria-label={tt("base")}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="revenue">{tt("baseRevenue")}</SelectItem>
                    <SelectItem value="profit">{tt("baseProfit")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>{tt("rate")}</Label>
                <NumericInput value={custom.rate} onChange={(v) => set({ rate: v ?? 0 })} />
              </div>
            </div>
            <Collapsible>
              <CollapsibleTrigger asChild>
                <Button variant="ghost" size="sm" className="px-0"><ChevronDown className="w-4 h-4 mr-1" />{tt("advanced")}</Button>
              </CollapsibleTrigger>
              <CollapsibleContent className="grid sm:grid-cols-2 gap-3 pt-2">
                <div className="space-y-1"><Label>{tt("revenueFloor")}</Label>
                  <NumericInput value={custom.revenueFloorRate ?? 0} onChange={(v) => set({ revenueFloorRate: v || null })} /></div>
                <div className="space-y-1"><Label>{tt("employeeFloor")}</Label>
                  <NumericInput value={custom.perEmployeeMonthlyFloor ?? 0} onChange={(v) => set({ perEmployeeMonthlyFloor: v || null })} /></div>
                <div className="space-y-1"><Label>{tt("payrollMode")}</Label>
                  <Select value={custom.payrollMode} onValueChange={(v) => set({ payrollMode: v as any, payrollRate: v === "separate" ? (custom.payrollRate ?? 24) : null })}>
                    <SelectTrigger aria-label={tt("payrollMode")}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="separate">{tt("payrollSeparate")}</SelectItem>
                      <SelectItem value="included">{tt("payrollIncluded")}</SelectItem>
                      <SelectItem value="none">{tt("payrollNone")}</SelectItem>
                    </SelectContent>
                  </Select></div>
                {custom.payrollMode === "separate" && (
                  <div className="space-y-1"><Label>{tt("payrollRate")}</Label>
                    <NumericInput value={custom.payrollRate ?? 0} onChange={(v) => set({ payrollRate: v ?? 0 })} /></div>
                )}
                <div className="space-y-1"><Label>{tt("salaryBasis")}</Label>
                  <Select value={custom.salaryBasis} onValueChange={(v) => set({ salaryBasis: v as any })}>
                    <SelectTrigger aria-label={tt("salaryBasis")}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="gross">{tt("basisGross")}</SelectItem>
                      <SelectItem value="net">{tt("basisNet")}</SelectItem>
                      <SelectItem value="employer_cost">{tt("basisEmployer")}</SelectItem>
                    </SelectContent>
                  </Select></div>
                <div className="space-y-1"><Label>{tt("fixedDuty")}</Label>
                  <NumericInput value={custom.fixedDuty} onChange={(v) => set({ fixedDuty: v ?? 0 })} /></div>
                <div className="space-y-1"><Label>{tt("taxAdjustment")}</Label>
                  <NumericInput value={custom.taxAdjustment} onChange={(v) => set({ taxAdjustment: v ?? 0 })} /></div>
              </CollapsibleContent>
            </Collapsible>

            <div className="flex gap-2">
              <Input placeholder={tt("namePh")} value={customName} onChange={(e) => setCustomName(e.target.value)} maxLength={120} />
              <Button variant="outline" onClick={saveTemplate} disabled={!user || !customName.trim() || save.isPending}>{tt("saveAs")}</Button>
            </div>
            {!user && <p className="text-xs text-muted-foreground">{tt("signInToSave")}</p>}
            {user && (
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">{tt("saved")}</p>
                {(list.data || []).length === 0 && <p className="text-xs text-muted-foreground">{tt("noSaved")}</p>}
                {(list.data || []).map((sp) => (
                  <div key={sp.id} className="flex items-center justify-between gap-2 text-sm border rounded px-2 py-1">
                    <span className="truncate">{sp.name}</span>
                    <div className="flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => { setCustom(sp.config); setCustomName(sp.name); }}>{tt("load")}</Button>
                      <Button size="icon" variant="ghost" aria-label={tt("delete")} onClick={() => remove.mutate(sp.id)}><Trash2 className="w-4 h-4" /></Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </TabsContent>
        </Tabs>

        <div className="grid sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label>{tt("employees")}</Label>
            <NumericInput value={employees} onChange={setEmployees} />
          </div>
          <div className="space-y-1">
            <Label>{tt("months")}</Label>
            <NumericInput value={months} onChange={(v) => setMonths(Math.max(1, v || 1))} />
          </div>
        </div>

        {result && (
          <div className="rounded-lg bg-muted/50 p-3 space-y-1 text-sm" data-testid="tax-preview">
            <p className="font-medium">{tt("preview")}</p>
            <Row l={tt("mainTax")} v={fmt(result.mainTax)} />
            {result.minimumApplied !== "none" && <p className="text-xs text-muted-foreground">{tt("floorApplied")}</p>}
            <Row l={tt("contributions")} v={fmt(result.payrollContribution)} />
            <Row l={tt("duties")} v={fmt(result.fixedDuty)} />
            <Row l={tt("total")} v={fmt(result.total)} strong />
            <Row l={tt("effective")} v={`${(result.effectiveRate * 100).toFixed(1)}%`} />
            <Row l={tt("ebt")} v={fmt(result.ebt)} />
            <Row l={tt("net")} v={fmt(result.netProfit)} strong />
            {(result.warnings.length > 0 || (needsEmployees && employees == null)) && (
              <ul className="pt-2 space-y-1">
                {result.warnings.map((w) => (
                  <li key={w} className="flex gap-1 text-xs text-amber-600 dark:text-amber-400"><AlertTriangle className="w-3.5 h-3.5 shrink-0" />{tt(`w.${w}`)}</li>
                ))}
              </ul>
            )}
            <p className="text-xs text-muted-foreground pt-1">{tt("periodNote")}</p>
          </div>
        )}

        <div className="flex justify-end">
          <Button onClick={apply} disabled={!config}>{tt("apply")}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Row({ l, v, strong }: { l: string; v: string; strong?: boolean }) {
  return <div className={`flex justify-between ${strong ? "font-semibold" : ""}`}><span>{l}</span><span className="font-mono">{v}</span></div>;
}
