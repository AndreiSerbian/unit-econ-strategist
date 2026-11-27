DROP POLICY IF EXISTS "Business tools are viewable by everyone" ON public.business_tools;
REVOKE SELECT ON public.business_tools FROM anon;
GRANT SELECT ON public.business_tools TO authenticated;
CREATE POLICY "Business tools are viewable by signed-in users" ON public.business_tools FOR SELECT TO authenticated USING ((select auth.uid()) IS NOT NULL);