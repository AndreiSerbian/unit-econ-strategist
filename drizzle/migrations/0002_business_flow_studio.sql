
-- Helper: does the signed-in user own the project?
CREATE OR REPLACE FUNCTION public.owns_project(_project_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.projects WHERE id = _project_id AND user_id = auth.uid())
$$;
REVOKE EXECUTE ON FUNCTION public.owns_project(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.owns_project(uuid) TO authenticated, service_role;

-- MAPS
CREATE TABLE public.process_maps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  business_model text,
  schema_version integer NOT NULL DEFAULT 1,
  viewport jsonb,
  is_demo boolean NOT NULL DEFAULT false,
  is_financially_active boolean NOT NULL DEFAULT false,
  graph_revision integer NOT NULL DEFAULT 0,
  structure_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT process_maps_demo_not_financial CHECK (NOT (is_demo AND is_financially_active))
);
CREATE INDEX process_maps_project_idx ON public.process_maps (project_id, created_at);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.process_maps TO authenticated;
GRANT ALL ON public.process_maps TO service_role;
ALTER TABLE public.process_maps ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners select maps" ON public.process_maps FOR SELECT TO authenticated USING (project_id IN (SELECT id FROM public.projects WHERE user_id = (select auth.uid())));
CREATE POLICY "Owners insert maps" ON public.process_maps FOR INSERT TO authenticated WITH CHECK (project_id IN (SELECT id FROM public.projects WHERE user_id = (select auth.uid())));
CREATE POLICY "Owners update maps" ON public.process_maps FOR UPDATE TO authenticated USING (project_id IN (SELECT id FROM public.projects WHERE user_id = (select auth.uid()))) WITH CHECK (project_id IN (SELECT id FROM public.projects WHERE user_id = (select auth.uid())));
CREATE POLICY "Owners delete maps" ON public.process_maps FOR DELETE TO authenticated USING (project_id IN (SELECT id FROM public.projects WHERE user_id = (select auth.uid())));
CREATE TRIGGER process_maps_updated_at BEFORE UPDATE ON public.process_maps FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- NODES
CREATE TABLE public.process_nodes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  map_id uuid NOT NULL REFERENCES public.process_maps(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,
  node_type text NOT NULL,
  category text NOT NULL,
  label text NOT NULL,
  description text,
  position_x double precision NOT NULL DEFAULT 0,
  position_y double precision NOT NULL DEFAULT 0,
  parent_node_id uuid REFERENCES public.process_nodes(id) ON DELETE SET NULL,
  entity_ref jsonb,
  financial_behavior text NOT NULL DEFAULT 'structural',
  operational_params jsonb NOT NULL DEFAULT '{}'::jsonb,
  display_settings jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT process_nodes_behavior_chk CHECK (financial_behavior IN ('reference','cost_source','transformation','output','revenue_source','structural'))
);
CREATE INDEX process_nodes_map_idx ON public.process_nodes (map_id);
CREATE INDEX process_nodes_project_idx ON public.process_nodes (project_id);
CREATE INDEX process_nodes_parent_idx ON public.process_nodes (parent_node_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.process_nodes TO authenticated;
GRANT ALL ON public.process_nodes TO service_role;
ALTER TABLE public.process_nodes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners select nodes" ON public.process_nodes FOR SELECT TO authenticated USING (project_id IN (SELECT id FROM public.projects WHERE user_id = (select auth.uid())));
CREATE POLICY "Owners insert nodes" ON public.process_nodes FOR INSERT TO authenticated WITH CHECK (project_id IN (SELECT id FROM public.projects WHERE user_id = (select auth.uid())));
CREATE POLICY "Owners update nodes" ON public.process_nodes FOR UPDATE TO authenticated USING (project_id IN (SELECT id FROM public.projects WHERE user_id = (select auth.uid()))) WITH CHECK (project_id IN (SELECT id FROM public.projects WHERE user_id = (select auth.uid())));
CREATE POLICY "Owners delete nodes" ON public.process_nodes FOR DELETE TO authenticated USING (project_id IN (SELECT id FROM public.projects WHERE user_id = (select auth.uid())));
CREATE TRIGGER process_nodes_updated_at BEFORE UPDATE ON public.process_nodes FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Validate entity reference belongs to the project
CREATE OR REPLACE FUNCTION public.process_entity_in_project(_ref jsonb, _project_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE k text; eid text;
BEGIN
  IF _ref IS NULL OR _ref = 'null'::jsonb THEN RETURN true; END IF;
  k := _ref->>'kind'; eid := _ref->>'id';
  IF k = 'product' THEN RETURN EXISTS (SELECT 1 FROM products WHERE id::text = eid AND project_id = _project_id);
  ELSIF k = 'material' THEN RETURN EXISTS (SELECT 1 FROM raw_materials WHERE id::text = eid AND project_id = _project_id);
  ELSIF k = 'channel' THEN RETURN EXISTS (SELECT 1 FROM sales_channels WHERE id::text = eid AND project_id = _project_id);
  ELSE RETURN true; -- expense keys live inside project-scoped JSON, validated client-side
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.validate_process_node()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM process_maps WHERE id = NEW.map_id AND project_id = NEW.project_id) THEN
    RAISE EXCEPTION 'process_node_project_mismatch';
  END IF;
  IF NEW.parent_node_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM process_nodes WHERE id = NEW.parent_node_id AND map_id = NEW.map_id) THEN
    RAISE EXCEPTION 'process_node_parent_other_map';
  END IF;
  IF NOT public.process_entity_in_project(NEW.entity_ref, NEW.project_id) THEN
    RAISE EXCEPTION 'process_node_entity_other_project';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER process_nodes_validate BEFORE INSERT OR UPDATE ON public.process_nodes FOR EACH ROW EXECUTE FUNCTION public.validate_process_node();

-- EDGES
CREATE TABLE public.process_edges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  map_id uuid NOT NULL REFERENCES public.process_maps(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,
  source_node_id uuid NOT NULL REFERENCES public.process_nodes(id) ON DELETE CASCADE,
  target_node_id uuid NOT NULL REFERENCES public.process_nodes(id) ON DELETE CASCADE,
  source_handle text,
  target_handle text,
  edge_type text NOT NULL,
  resource_ref text,
  product_ref uuid,
  quantity numeric,
  unit text,
  allocation_percentage numeric,
  flow_params jsonb NOT NULL DEFAULT '{}'::jsonb,
  label text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT process_edges_type_chk CHECK (edge_type IN ('material','resource','information','financial','waste','dependency','feedback')),
  CONSTRAINT process_edges_alloc_chk CHECK (allocation_percentage IS NULL OR (allocation_percentage >= 0 AND allocation_percentage <= 100))
);
CREATE INDEX process_edges_map_idx ON public.process_edges (map_id);
CREATE INDEX process_edges_project_idx ON public.process_edges (project_id, resource_ref);
CREATE INDEX process_edges_source_idx ON public.process_edges (source_node_id);
CREATE INDEX process_edges_target_idx ON public.process_edges (target_node_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.process_edges TO authenticated;
GRANT ALL ON public.process_edges TO service_role;
ALTER TABLE public.process_edges ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners select edges" ON public.process_edges FOR SELECT TO authenticated USING (project_id IN (SELECT id FROM public.projects WHERE user_id = (select auth.uid())));
CREATE POLICY "Owners insert edges" ON public.process_edges FOR INSERT TO authenticated WITH CHECK (project_id IN (SELECT id FROM public.projects WHERE user_id = (select auth.uid())));
CREATE POLICY "Owners update edges" ON public.process_edges FOR UPDATE TO authenticated USING (project_id IN (SELECT id FROM public.projects WHERE user_id = (select auth.uid()))) WITH CHECK (project_id IN (SELECT id FROM public.projects WHERE user_id = (select auth.uid())));
CREATE POLICY "Owners delete edges" ON public.process_edges FOR DELETE TO authenticated USING (project_id IN (SELECT id FROM public.projects WHERE user_id = (select auth.uid())));
CREATE TRIGGER process_edges_updated_at BEFORE UPDATE ON public.process_edges FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.validate_process_edge()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE total numeric;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM process_maps WHERE id = NEW.map_id AND project_id = NEW.project_id) THEN
    RAISE EXCEPTION 'process_edge_project_mismatch';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM process_nodes WHERE id = NEW.source_node_id AND map_id = NEW.map_id)
     OR NOT EXISTS (SELECT 1 FROM process_nodes WHERE id = NEW.target_node_id AND map_id = NEW.map_id) THEN
    RAISE EXCEPTION 'process_edge_node_other_map';
  END IF;
  IF NEW.product_ref IS NOT NULL AND NOT EXISTS (SELECT 1 FROM products WHERE id = NEW.product_ref AND project_id = NEW.project_id) THEN
    RAISE EXCEPTION 'process_edge_product_other_project';
  END IF;
  -- Project-level allocation across financially active maps must not exceed 100%
  IF NEW.resource_ref IS NOT NULL AND NEW.allocation_percentage IS NOT NULL
     AND EXISTS (SELECT 1 FROM process_maps WHERE id = NEW.map_id AND is_financially_active) THEN
    SELECT COALESCE(SUM(e.allocation_percentage), 0) INTO total
      FROM process_edges e JOIN process_maps m ON m.id = e.map_id
     WHERE e.project_id = NEW.project_id AND e.resource_ref = NEW.resource_ref
       AND m.is_financially_active AND e.id <> NEW.id;
    IF total + NEW.allocation_percentage > 100.0001 THEN
      RAISE EXCEPTION 'process_allocation_exceeds_100';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER process_edges_validate BEFORE INSERT OR UPDATE ON public.process_edges FOR EACH ROW EXECUTE FUNCTION public.validate_process_edge();

-- SCENARIO OVERRIDES (stable scenario ids)
CREATE TABLE public.process_scenario_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  map_id uuid NOT NULL REFERENCES public.process_maps(id) ON DELETE CASCADE,
  scenario_id uuid NOT NULL REFERENCES public.scenarios(id) ON DELETE CASCADE,
  target_kind text NOT NULL CHECK (target_kind IN ('node','edge')),
  target_id uuid NOT NULL,
  param text NOT NULL,
  value numeric,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (scenario_id, map_id, target_kind, target_id, param)
);
CREATE INDEX process_overrides_map_idx ON public.process_scenario_overrides (map_id);
CREATE INDEX process_overrides_project_idx ON public.process_scenario_overrides (project_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.process_scenario_overrides TO authenticated;
GRANT ALL ON public.process_scenario_overrides TO service_role;
ALTER TABLE public.process_scenario_overrides ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners select overrides" ON public.process_scenario_overrides FOR SELECT TO authenticated USING (project_id IN (SELECT id FROM public.projects WHERE user_id = (select auth.uid())));
CREATE POLICY "Owners insert overrides" ON public.process_scenario_overrides FOR INSERT TO authenticated WITH CHECK (project_id IN (SELECT id FROM public.projects WHERE user_id = (select auth.uid())));
CREATE POLICY "Owners update overrides" ON public.process_scenario_overrides FOR UPDATE TO authenticated USING (project_id IN (SELECT id FROM public.projects WHERE user_id = (select auth.uid()))) WITH CHECK (project_id IN (SELECT id FROM public.projects WHERE user_id = (select auth.uid())));
CREATE POLICY "Owners delete overrides" ON public.process_scenario_overrides FOR DELETE TO authenticated USING (project_id IN (SELECT id FROM public.projects WHERE user_id = (select auth.uid())));

CREATE OR REPLACE FUNCTION public.validate_process_override()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM process_maps WHERE id = NEW.map_id AND project_id = NEW.project_id)
     OR NOT EXISTS (SELECT 1 FROM scenarios WHERE id = NEW.scenario_id AND project_id = NEW.project_id) THEN
    RAISE EXCEPTION 'process_override_project_mismatch';
  END IF;
  IF NEW.target_kind = 'node' AND NOT EXISTS (SELECT 1 FROM process_nodes WHERE id = NEW.target_id AND map_id = NEW.map_id) THEN
    RAISE EXCEPTION 'process_override_target_other_map';
  END IF;
  IF NEW.target_kind = 'edge' AND NOT EXISTS (SELECT 1 FROM process_edges WHERE id = NEW.target_id AND map_id = NEW.map_id) THEN
    RAISE EXCEPTION 'process_override_target_other_map';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER process_overrides_validate BEFORE INSERT OR UPDATE ON public.process_scenario_overrides FOR EACH ROW EXECUTE FUNCTION public.validate_process_override();

-- COST REVISIONS
CREATE TABLE public.process_cost_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  map_id uuid REFERENCES public.process_maps(id) ON DELETE SET NULL,
  output_node_id uuid,
  scope text NOT NULL DEFAULT 'unit_cogs',
  components jsonb NOT NULL,
  allocations jsonb NOT NULL DEFAULT '[]'::jsonb,
  sensitivities jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_inputs jsonb NOT NULL DEFAULT '{}'::jsonb,
  graph_revision integer,
  structure_hash text,
  status text NOT NULL DEFAULT 'valid' CHECK (status IN ('valid','superseded','invalid','stale')),
  approved_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX process_cost_revisions_product_idx ON public.process_cost_revisions (product_id, created_at DESC);
CREATE INDEX process_cost_revisions_project_idx ON public.process_cost_revisions (project_id);
CREATE INDEX process_cost_revisions_map_idx ON public.process_cost_revisions (map_id);
GRANT SELECT, INSERT, UPDATE ON public.process_cost_revisions TO authenticated;
GRANT ALL ON public.process_cost_revisions TO service_role;
ALTER TABLE public.process_cost_revisions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners select revisions" ON public.process_cost_revisions FOR SELECT TO authenticated USING (project_id IN (SELECT id FROM public.projects WHERE user_id = (select auth.uid())));
CREATE POLICY "Owners insert revisions" ON public.process_cost_revisions FOR INSERT TO authenticated WITH CHECK (project_id IN (SELECT id FROM public.projects WHERE user_id = (select auth.uid())));
CREATE POLICY "Owners update revisions" ON public.process_cost_revisions FOR UPDATE TO authenticated USING (project_id IN (SELECT id FROM public.projects WHERE user_id = (select auth.uid()))) WITH CHECK (project_id IN (SELECT id FROM public.projects WHERE user_id = (select auth.uid())));

-- PRODUCT COST SOURCE
ALTER TABLE public.products
  ADD COLUMN cost_source text NOT NULL DEFAULT 'existing',
  ADD COLUMN cost_source_map_id uuid REFERENCES public.process_maps(id) ON DELETE SET NULL,
  ADD COLUMN cost_source_output_node_id uuid,
  ADD COLUMN cost_source_validation_status text,
  ADD COLUMN cost_source_revision_id uuid REFERENCES public.process_cost_revisions(id) ON DELETE SET NULL;
ALTER TABLE public.products ADD CONSTRAINT products_cost_source_chk CHECK (cost_source IN ('existing','process'));
ALTER TABLE public.products ADD CONSTRAINT products_cost_source_status_chk CHECK (cost_source_validation_status IS NULL OR cost_source_validation_status IN ('draft','pending','valid','invalid','stale'));
CREATE INDEX products_cost_source_map_idx ON public.products (cost_source_map_id);
CREATE INDEX products_cost_source_revision_idx ON public.products (cost_source_revision_id);

-- Atomic activation with server-side stale checks
CREATE OR REPLACE FUNCTION public.activate_process_cost_source(
  p_product_id uuid, p_map_id uuid, p_output_node_id uuid,
  p_expected_structure_hash text, p_source_inputs jsonb,
  p_components jsonb, p_allocations jsonb, p_sensitivities jsonb, p_scope text DEFAULT 'unit_cogs'
) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE prod record; m record; rev_id uuid; k text; v jsonb;
BEGIN
  SELECT * INTO prod FROM products WHERE id = p_product_id FOR UPDATE;
  IF prod IS NULL OR NOT public.owns_project(prod.project_id) THEN RAISE EXCEPTION 'not_authorized'; END IF;
  SELECT * INTO m FROM process_maps WHERE id = p_map_id FOR UPDATE;
  IF m IS NULL OR m.project_id <> prod.project_id THEN RAISE EXCEPTION 'process_map_other_project'; END IF;
  IF m.is_demo THEN RAISE EXCEPTION 'process_demo_map_not_financial'; END IF;
  IF m.structure_hash IS DISTINCT FROM p_expected_structure_hash THEN RAISE EXCEPTION 'process_stale_graph'; END IF;
  IF NOT EXISTS (SELECT 1 FROM process_nodes WHERE id = p_output_node_id AND map_id = p_map_id
                 AND entity_ref->>'kind' = 'product' AND entity_ref->>'id' = p_product_id::text) THEN
    RAISE EXCEPTION 'process_output_not_bound';
  END IF;
  -- canonical material prices must match what the user reconciled against
  FOR k, v IN SELECT * FROM jsonb_each(COALESCE(p_source_inputs->'materials', '{}'::jsonb)) LOOP
    IF NOT EXISTS (SELECT 1 FROM raw_materials WHERE id::text = k AND project_id = prod.project_id AND price_per_unit = (v)::numeric) THEN
      RAISE EXCEPTION 'process_stale_source';
    END IF;
  END LOOP;
  UPDATE process_cost_revisions SET status = 'superseded' WHERE product_id = p_product_id AND status = 'valid';
  INSERT INTO process_cost_revisions (project_id, product_id, map_id, output_node_id, scope, components, allocations, sensitivities, source_inputs, graph_revision, structure_hash, status)
  VALUES (prod.project_id, p_product_id, p_map_id, p_output_node_id, p_scope, p_components, COALESCE(p_allocations,'[]'::jsonb), COALESCE(p_sensitivities,'[]'::jsonb), COALESCE(p_source_inputs,'{}'::jsonb), m.graph_revision, m.structure_hash, 'valid')
  RETURNING id INTO rev_id;
  UPDATE process_maps SET is_financially_active = true WHERE id = p_map_id;
  UPDATE products SET cost_source = 'process', cost_source_map_id = p_map_id, cost_source_output_node_id = p_output_node_id,
         cost_source_validation_status = 'valid', cost_source_revision_id = rev_id WHERE id = p_product_id;
  RETURN rev_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.activate_process_cost_source(uuid, uuid, uuid, text, jsonb, jsonb, jsonb, jsonb, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.activate_process_cost_source(uuid, uuid, uuid, text, jsonb, jsonb, jsonb, jsonb, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.restore_existing_cost_source(p_product_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE prod record;
BEGIN
  SELECT * INTO prod FROM products WHERE id = p_product_id FOR UPDATE;
  IF prod IS NULL OR NOT public.owns_project(prod.project_id) THEN RAISE EXCEPTION 'not_authorized'; END IF;
  UPDATE process_cost_revisions SET status = 'superseded' WHERE product_id = p_product_id AND status IN ('valid','stale','invalid');
  UPDATE products SET cost_source = 'existing', cost_source_map_id = NULL, cost_source_output_node_id = NULL,
         cost_source_validation_status = NULL, cost_source_revision_id = NULL WHERE id = p_product_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.restore_existing_cost_source(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.restore_existing_cost_source(uuid) TO authenticated;

-- If a bound output node is deleted, mark the product's process cost invalid (never silently fall back)
CREATE OR REPLACE FUNCTION public.invalidate_on_output_delete()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  UPDATE products SET cost_source_validation_status = 'invalid'
   WHERE cost_source = 'process' AND cost_source_output_node_id = OLD.id;
  RETURN OLD;
END $$;
CREATE TRIGGER process_nodes_invalidate AFTER DELETE ON public.process_nodes FOR EACH ROW EXECUTE FUNCTION public.invalidate_on_output_delete();

-- Prevent deleting a map that is the active cost source of a product: mark invalid instead of silent fallback
CREATE OR REPLACE FUNCTION public.invalidate_on_map_delete()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  UPDATE products SET cost_source_validation_status = 'invalid'
   WHERE cost_source = 'process' AND cost_source_map_id = OLD.id;
  RETURN OLD;
END $$;
CREATE TRIGGER process_maps_invalidate BEFORE DELETE ON public.process_maps FOR EACH ROW EXECUTE FUNCTION public.invalidate_on_map_delete();
