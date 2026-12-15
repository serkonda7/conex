-- Restore plans become the `restore` module (`object_modules`).
INSERT INTO "object_modules" ("module", "device_id", "virtual_machine_id", "data")
SELECT 'restore', "device_id", "virtual_machine_id", jsonb_build_object(
	'restore_order', "restore_order",
	'rto_minutes', "rto_minutes",
	'rpo_minutes', "rpo_minutes",
	'contact', "contact",
	'notes', "notes"
)
FROM "restore_plans";--> statement-breakpoint
DROP TABLE "restore_plans";
