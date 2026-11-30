import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { NODE_CATALOG, CATEGORY_ORDER, CATEGORY_TOKEN } from "@/lib/process-flow/nodeCatalog";
import type { NodeType, EntityRef } from "@/lib/process-flow/types";
import { ICONS } from "./icons";
import { Link2, Search } from "lucide-react";

export interface LibraryEntity { kind: EntityRef["kind"]; id: string; name: string; nodeType: NodeType }

interface Props {
  tr: (k: string) => string;
  entities: LibraryEntity[];
  onAdd: (type: NodeType, entity?: LibraryEntity) => void;
}

export const DND_MIME = "application/x-flow-node";

export function NodeLibrary({ tr, entities, onAdd }: Props) {
  const [q, setQ] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const ql = q.trim().toLowerCase();
  const items = useMemo(() => NODE_CATALOG.filter((n) => (advanced || !n.advanced || ql) && (!ql || tr(`n.${n.type}`).toLowerCase().includes(ql) || n.type.includes(ql))), [advanced, ql, tr]);
  const ents = useMemo(() => entities.filter((e) => !ql || e.name.toLowerCase().includes(ql)), [entities, ql]);

  const drag = (ev: React.DragEvent, payload: object) => {
    ev.dataTransfer.setData(DND_MIME, JSON.stringify(payload));
    ev.dataTransfer.effectAllowed = "move";
  };

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-2 border-b p-2">
        <div className="relative">
          <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("search")} aria-label={tr("search")} className="h-9 pl-8" />
        </div>
        <div className="flex items-center gap-2">
          <Switch id="pf-adv" checked={advanced} onCheckedChange={setAdvanced} />
          <Label htmlFor="pf-adv" className="text-xs">{tr("showAdvanced")}</Label>
        </div>
        <p className="text-[11px] text-muted-foreground">{tr("dragHint")}</p>
      </div>
      <ScrollArea className="flex-1">
        <div className="space-y-3 p-2">
          {ents.length > 0 && (
            <section>
              <h4 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{tr("companyEntities")}</h4>
              <div className="space-y-1">
                {ents.map((e) => (
                  <button key={`${e.kind}:${e.id}`} type="button" draggable onDragStart={(ev) => drag(ev, { type: e.nodeType, entity: e })} onClick={() => onAdd(e.nodeType, e)}
                    className="flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-xs hover:bg-muted">
                    <Link2 className="h-3.5 w-3.5 shrink-0 text-primary" />
                    <span className="truncate">{e.name}</span>
                    <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">{tr(e.kind === "product" ? "products" : e.kind === "material" ? "materials" : "expenses")}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
          {CATEGORY_ORDER.map((cat) => {
            const list = items.filter((n) => n.category === cat);
            if (!list.length) return null;
            return (
              <section key={cat}>
                <h4 className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  <span className="h-2 w-2 rounded-full" style={{ background: `hsl(var(${CATEGORY_TOKEN[cat]}))` }} />{tr(`cat.${cat}`)}
                </h4>
                <div className="grid grid-cols-2 gap-1">
                  {list.map((n) => {
                    const Icon = ICONS[n.icon];
                    return (
                      <button key={n.type} type="button" draggable onDragStart={(ev) => drag(ev, { type: n.type })} onClick={() => onAdd(n.type)}
                        className="flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-left text-xs hover:bg-muted" aria-label={`${tr("addNode")}: ${tr(`n.${n.type}`)}`}>
                        {Icon && <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: `hsl(var(${CATEGORY_TOKEN[cat]}))` }} />}
                        <span className="truncate">{tr(`n.${n.type}`)}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </ScrollArea>
    </div>
  );
}
