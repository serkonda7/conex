-- Built-in saved filters of the device list, matching the device tiles of the
-- tenant and site pages: active devices and VMs per role group (a role also
-- matches its child roles). `Sonstige Geräte` excludes the other groups' roles
-- (`!<id>`), so it keeps covering roles added later. Appended to the list
-- already saved; a filter of the same name is kept as it is.
WITH "builtin" ("ord", "name", "role_keys", "negate") AS (
	VALUES
		(1, 'PCs', ARRAY['pc'], false),
		(2, 'Server & VMs', ARRAY['server'], false),
		(3, 'Netzwerkkomponenten', ARRAY['switch', 'ap', 'firewall', 'modem'], false),
		(4, 'Sonstige Geräte', ARRAY['pc', 'server', 'switch', 'ap', 'firewall', 'modem'], true)
),
"added" AS (
	SELECT jsonb_agg(
		jsonb_build_object(
			'name', b."name",
			'values', jsonb_build_object(
				'status', jsonb_build_array('active'),
				'role', (
					SELECT jsonb_agg(CASE WHEN b."negate" THEN '!' ELSE '' END || r."id"::text ORDER BY r."id")
					FROM "device_roles" r
					WHERE r."key" = ANY (b."role_keys")
				)
			)
		)
		ORDER BY b."ord"
	) AS "items"
	FROM "builtin" b
	WHERE NOT EXISTS (
		SELECT 1
		FROM "saved_filters" s, jsonb_array_elements(s."items") e
		WHERE s."table_key" = 'devices' AND e->>'name' = b."name"
	)
)
INSERT INTO "saved_filters" ("table_key", "items", "updated_at")
SELECT 'devices', "items", extract(epoch FROM now())::bigint
FROM "added"
WHERE "items" IS NOT NULL
ON CONFLICT ("table_key") DO UPDATE
SET "items" = "saved_filters"."items" || excluded."items", "updated_at" = excluded."updated_at"
-- A table holds at most 100 saved filters.
WHERE jsonb_array_length("saved_filters"."items") + jsonb_array_length(excluded."items") <= 100;
