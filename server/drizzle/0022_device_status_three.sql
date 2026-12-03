-- Device and VM status shrinks to `active` / `inactive` / `decommissioned`:
-- `staged` (billed) becomes `active`, `planned` becomes `inactive`.
UPDATE "devices" SET "status" = 'active' WHERE "status" = 'staged';--> statement-breakpoint
UPDATE "devices" SET "status" = 'inactive' WHERE "status" = 'planned';--> statement-breakpoint
UPDATE "virtual_machines" SET "status" = 'active' WHERE "status" = 'staged';--> statement-breakpoint
UPDATE "virtual_machines" SET "status" = 'inactive' WHERE "status" = 'planned';--> statement-breakpoint
-- Changelog snapshots of devices and VMs keep a status that still has a label.
UPDATE "object_changes"
SET "prechange_data" = jsonb_set(
	"prechange_data",
	'{status}',
	to_jsonb(CASE "prechange_data"->>'status' WHEN 'staged' THEN 'active' ELSE 'inactive' END)
)
WHERE "object_type" IN ('device', 'virtual_machine')
	AND "prechange_data"->>'status' IN ('staged', 'planned');--> statement-breakpoint
UPDATE "object_changes"
SET "postchange_data" = jsonb_set(
	"postchange_data",
	'{status}',
	to_jsonb(CASE "postchange_data"->>'status' WHEN 'staged' THEN 'active' ELSE 'inactive' END)
)
WHERE "object_type" IN ('device', 'virtual_machine')
	AND "postchange_data"->>'status' IN ('staged', 'planned');--> statement-breakpoint
-- The device list's `active` filter becomes a `status` filter: `true` keeps
-- active devices and VMs, `false` the inactive and decommissioned ones; both
-- values (or anything else) is no filter.
UPDATE "saved_filters"
SET "filters" = (
	SELECT jsonb_agg(
		CASE
			WHEN f->'values' ? 'active' THEN jsonb_set(
				f,
				'{values}',
				(f->'values') - 'active' || CASE
					WHEN f->'values'->'active' IN ('["true"]'::jsonb, '"true"'::jsonb)
						THEN '{"status": ["active"]}'::jsonb
					WHEN f->'values'->'active' IN ('["false"]'::jsonb, '"false"'::jsonb)
						THEN '{"status": ["inactive", "decommissioned"]}'::jsonb
					ELSE '{}'::jsonb
				END
			)
			ELSE f
		END
		ORDER BY ord
	)
	FROM jsonb_array_elements("filters") WITH ORDINALITY AS e(f, ord)
)
WHERE "table_key" = 'devices' AND jsonb_array_length("filters") > 0;
