ALTER TABLE "managed_bundles" ADD COLUMN "device_rules" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- Role assignments become rules: a bundle's roles turn into one
-- `device_role in [...]` group (which covers their child roles), minus the
-- child roles that set another bundle (they used to override it). The
-- group bills the bundle's object metrics (`objects`, `ports`,
-- `presence`); `base` and `storage` stay on the bundle.
-- The metrics that relied on built-in roles or the backup flag become a
-- rule group billing a generic metric: `wlan` → `presence` of `ap`
-- devices, `switch_ports` → `ports` of `switch` devices, `backed_up` →
-- `objects` marked as backed up, `m365_users` → `objects` of employees
-- linked to Microsoft 365.
DO $$
DECLARE
	b record;
	m jsonb;
	metric text;
	groups jsonb;
	ids jsonb;
	excl jsonb;
	cond jsonb;
	own text[];
	contract jsonb;
	seen text[];
	role_ap integer;
	role_switch integer;
BEGIN
	SELECT id INTO role_ap FROM device_roles WHERE key = 'ap';
	SELECT id INTO role_switch FROM device_roles WHERE key = 'switch';
	FOR b IN SELECT id, billing_metrics FROM managed_bundles LOOP
		groups := '[]'::jsonb;
		own := '{}';
		contract := '[]'::jsonb;
		seen := '{}';
		FOR m IN SELECT value FROM jsonb_array_elements(b.billing_metrics) LOOP
			metric := m->>'metric';
			IF metric IN ('objects', 'ports', 'presence') THEN
				IF NOT metric = ANY(own) THEN
					own := array_append(own, metric);
				END IF;
			ELSIF metric IN ('base', 'storage') THEN
				IF NOT metric = ANY(seen) THEN
					seen := array_append(seen, metric);
					contract := contract || jsonb_build_array(m);
				END IF;
			ELSIF metric = 'wlan' THEN
				IF role_ap IS NOT NULL THEN
					groups := groups || jsonb_build_array(jsonb_build_object(
						'conditions', jsonb_build_array(jsonb_build_object(
							'field', 'device_role', 'op', 'in', 'ids', jsonb_build_array(role_ap))),
						'metrics', '["presence"]'::jsonb));
				END IF;
			ELSIF metric = 'switch_ports' THEN
				IF role_switch IS NOT NULL THEN
					groups := groups || jsonb_build_array(jsonb_build_object(
						'conditions', jsonb_build_array(jsonb_build_object(
							'field', 'device_role', 'op', 'in', 'ids', jsonb_build_array(role_switch))),
						'metrics', '["ports"]'::jsonb));
				END IF;
			ELSIF metric = 'backed_up' THEN
				groups := groups || '[{"conditions": [{"field": "backed_up", "op": "is", "value": true}], "metrics": ["objects"]}]'::jsonb;
			ELSIF metric = 'm365_users' THEN
				groups := groups || '[{"conditions": [{"field": "kind", "op": "is", "value": "employee"}, {"field": "m365_linked", "op": "is", "value": true}], "metrics": ["objects"]}]'::jsonb;
			END IF;
		END LOOP;
		SELECT jsonb_agg(id ORDER BY id) INTO ids FROM device_roles WHERE managed_bundle_id = b.id;
		IF ids IS NOT NULL THEN
			cond := jsonb_build_array(jsonb_build_object('field', 'device_role', 'op', 'in', 'ids', ids));
			WITH RECURSIVE walk(id) AS (
				SELECT c.id FROM device_roles r JOIN device_roles c ON c.parent_id = r.id
				WHERE r.managed_bundle_id = b.id
				UNION
				SELECT c.id FROM walk w
				JOIN device_roles p ON p.id = w.id AND p.managed_bundle_id IS NULL
				JOIN device_roles c ON c.parent_id = p.id
			)
			SELECT jsonb_agg(x.id ORDER BY x.id) INTO excl FROM walk w JOIN device_roles x ON x.id = w.id
			WHERE x.managed_bundle_id IS NOT NULL AND x.managed_bundle_id <> b.id;
			IF excl IS NOT NULL THEN
				cond := cond || jsonb_build_array(
					jsonb_build_object('field', 'device_role', 'op', 'not_in', 'ids', excl));
			END IF;
			groups := jsonb_build_array(jsonb_build_object('conditions', cond, 'metrics', to_jsonb(own))) || groups;
		END IF;
		UPDATE managed_bundles SET device_rules = groups, billing_metrics = contract WHERE id = b.id;
	END LOOP;
END $$;--> statement-breakpoint
ALTER TABLE "managed_bundles" ALTER COLUMN "billing_metrics" SET DEFAULT '[]'::jsonb;--> statement-breakpoint
ALTER TABLE "device_roles" DROP CONSTRAINT "device_roles_managed_bundle_id_managed_bundles_id_fk";--> statement-breakpoint
DROP INDEX "device_roles_managed_bundle_id_idx";--> statement-breakpoint
ALTER TABLE "device_roles" DROP COLUMN "managed_bundle_id";
