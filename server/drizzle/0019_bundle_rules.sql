ALTER TABLE "managed_bundles" ADD COLUMN "device_rules" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- Role assignments become rules: a bundle's roles turn into one
-- `device_role in [...]` group (which covers their child roles), minus the
-- child roles that set another bundle (they used to override it).
-- The metrics that relied on built-in roles or the backup flag become
-- generic ones plus a rule group: `wlan` → `presence` of `ap` devices,
-- `switch_ports` → `ports` of `switch` devices, `backed_up` → `objects`
-- marked as backed up, `m365_users` → `objects` of employees linked to
-- Microsoft 365. A bundle mixing them with own roles now counts the
-- union of both, so such bundles should be reviewed.
DO $$
DECLARE
	b record;
	m jsonb;
	metric text;
	groups jsonb;
	ids jsonb;
	excl jsonb;
	cond jsonb;
	metrics jsonb;
	seen text[];
	role_ap integer;
	role_switch integer;
BEGIN
	SELECT id INTO role_ap FROM device_roles WHERE key = 'ap';
	SELECT id INTO role_switch FROM device_roles WHERE key = 'switch';
	FOR b IN SELECT id, billing_metrics FROM managed_bundles LOOP
		groups := '[]'::jsonb;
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
			groups := groups || jsonb_build_array(cond);
		END IF;
		metrics := '[]'::jsonb;
		seen := '{}';
		FOR m IN SELECT value FROM jsonb_array_elements(b.billing_metrics) LOOP
			metric := m->>'metric';
			IF metric = 'wlan' THEN
				metric := 'presence';
				IF role_ap IS NOT NULL THEN
					groups := groups || jsonb_build_array(jsonb_build_array(jsonb_build_object(
						'field', 'device_role', 'op', 'in', 'ids', jsonb_build_array(role_ap))));
				END IF;
			ELSIF metric = 'switch_ports' THEN
				metric := 'ports';
				IF role_switch IS NOT NULL THEN
					groups := groups || jsonb_build_array(jsonb_build_array(jsonb_build_object(
						'field', 'device_role', 'op', 'in', 'ids', jsonb_build_array(role_switch))));
				END IF;
			ELSIF metric = 'backed_up' THEN
				metric := 'objects';
				groups := groups || '[[{"field": "backed_up", "op": "is", "value": true}]]'::jsonb;
			ELSIF metric = 'm365_users' THEN
				metric := 'objects';
				groups := groups || '[[{"field": "kind", "op": "is", "value": "employee"}, {"field": "m365_linked", "op": "is", "value": true}]]'::jsonb;
			END IF;
			IF NOT metric = ANY(seen) THEN
				seen := array_append(seen, metric);
				metrics := metrics || jsonb_build_array(jsonb_set(m, '{metric}', to_jsonb(metric)));
			END IF;
		END LOOP;
		UPDATE managed_bundles SET device_rules = groups, billing_metrics = metrics WHERE id = b.id;
	END LOOP;
END $$;--> statement-breakpoint
ALTER TABLE "device_roles" DROP CONSTRAINT "device_roles_managed_bundle_id_managed_bundles_id_fk";--> statement-breakpoint
DROP INDEX "device_roles_managed_bundle_id_idx";--> statement-breakpoint
ALTER TABLE "device_roles" DROP COLUMN "managed_bundle_id";
