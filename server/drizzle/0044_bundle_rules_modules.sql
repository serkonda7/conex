-- Rule condition `backed_up is yes/no` becomes `module has/has_not backup`.
UPDATE "managed_bundles" SET "device_rules" = (
	SELECT coalesce(jsonb_agg(
		jsonb_set("g", '{conditions}', (
			SELECT coalesce(jsonb_agg(
				CASE WHEN "c"->>'field' = 'backed_up' THEN jsonb_build_object(
					'field', 'module',
					'op', CASE WHEN ("c"->'value')::boolean THEN 'has' ELSE 'has_not' END,
					'value', 'backup'
				) ELSE "c" END
				ORDER BY "ci"
			), '[]'::jsonb)
			FROM jsonb_array_elements("g"->'conditions') WITH ORDINALITY AS "cs"("c", "ci")
		))
		ORDER BY "gi"
	), '[]'::jsonb)
	FROM jsonb_array_elements("device_rules") WITH ORDINALITY AS "gs"("g", "gi")
)
WHERE jsonb_path_exists("device_rules", '$[*].conditions[*] ? (@.field == "backed_up")');--> statement-breakpoint
-- The contract metric `storage` (backup sizes of the matched backed-up
-- objects) becomes a sum of the backup size in every rule group: a sum only
-- counts objects that have the module, so the result is the same.
UPDATE "managed_bundles" SET
	"device_rules" = (
		SELECT coalesce(jsonb_agg(
			CASE WHEN "g" ? 'sum_field' THEN "g" ELSE "g" || jsonb_build_object(
				'metrics', ("g"->'metrics') || '["sum"]'::jsonb,
				'sum_field', 'backup.size_gb',
				'sum_step', "s"."step"
			) END
			ORDER BY "gi"
		), '[]'::jsonb)
		FROM jsonb_array_elements("managed_bundles"."device_rules") WITH ORDINALITY AS "gs"("g", "gi")
	),
	"billing_metrics" = (
		SELECT coalesce(jsonb_agg("m" ORDER BY "mi"), '[]'::jsonb)
		FROM jsonb_array_elements("managed_bundles"."billing_metrics") WITH ORDINALITY AS "ms"("m", "mi")
		WHERE "m"->>'metric' <> 'storage'
	)
FROM (
	SELECT "id", coalesce((
		SELECT ("m"->>'step_gb')::integer
		FROM jsonb_array_elements("billing_metrics") AS "m"
		WHERE "m"->>'metric' = 'storage'
		LIMIT 1
	), 500) AS "step"
	FROM "managed_bundles"
	WHERE jsonb_path_exists("billing_metrics", '$[*] ? (@.metric == "storage")')
) AS "s"
WHERE "managed_bundles"."id" = "s"."id";
