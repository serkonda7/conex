-- The object metric `ports` (connected ports) is gone; its rule groups keep
-- their other metrics.
UPDATE "managed_bundles" SET "device_rules" = (
	SELECT coalesce(jsonb_agg(
		jsonb_set("g", '{metrics}', ("g"->'metrics') - 'ports')
		ORDER BY "gi"
	), '[]'::jsonb)
	FROM jsonb_array_elements("device_rules") WITH ORDINALITY AS "gs"("g", "gi")
)
WHERE jsonb_path_exists("device_rules", '$[*].metrics[*] ? (@ == "ports")');
