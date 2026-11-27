import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { taxProfileConfigSchema, type TaxProfileConfig } from "@/config/taxPresets";

export interface SavedTaxProfile { id: string; name: string; config: TaxProfileConfig }

export function useTaxProfiles(userId: string | undefined) {
  const qc = useQueryClient();
  const key = ["tax_profiles", userId];

  const list = useQuery({
    queryKey: key,
    enabled: !!userId,
    queryFn: async (): Promise<SavedTaxProfile[]> => {
      const { data, error } = await supabase.from("tax_profiles").select("id,name,config").order("created_at", { ascending: false });
      if (error) throw error;
      return (data || []).flatMap((row) => {
        const parsed = taxProfileConfigSchema.safeParse(row.config);
        return parsed.success ? [{ id: row.id, name: row.name, config: parsed.data }] : [];
      });
    },
  });

  const save = useMutation({
    mutationFn: async ({ name, config }: { name: string; config: TaxProfileConfig }) => {
      const valid = taxProfileConfigSchema.parse(config);
      const { error } = await supabase.from("tax_profiles").insert({ user_id: userId!, name, config: valid as any });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("tax_profiles").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });

  return { list, save, remove };
}
