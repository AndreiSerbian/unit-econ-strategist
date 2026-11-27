CREATE TABLE public.tax_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  schema_version integer NOT NULL DEFAULT 1,
  config jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tax_profiles TO authenticated;
GRANT ALL ON public.tax_profiles TO service_role;
ALTER TABLE public.tax_profiles ENABLE ROW LEVEL SECURITY;
CREATE INDEX tax_profiles_user_created_idx ON public.tax_profiles (user_id, created_at DESC);
CREATE POLICY "tax_profiles_select_own" ON public.tax_profiles FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "tax_profiles_insert_own" ON public.tax_profiles FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "tax_profiles_update_own" ON public.tax_profiles FOR UPDATE TO authenticated USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "tax_profiles_delete_own" ON public.tax_profiles FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);
CREATE TRIGGER tax_profiles_updated_at BEFORE UPDATE ON public.tax_profiles FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();