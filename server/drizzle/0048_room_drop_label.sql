-- Drawn rooms lose their own label: the linked location's name labels them.
UPDATE "floorplan_drawings" SET "rooms" = (
	SELECT coalesce(jsonb_agg("r" - 'label' ORDER BY "ri"), '[]'::jsonb)
	FROM jsonb_array_elements("rooms") WITH ORDINALITY AS "rs"("r", "ri")
)
WHERE jsonb_path_exists("rooms", '$[*].label');
