-- TANSS peripheries are no longer matched: drop their roles, links and snapshot rows.
DELETE FROM "integration_device_roles" WHERE "periphery" = true;--> statement-breakpoint
DELETE FROM "external_links" WHERE "provider" = 'tanss' AND "entity_type" = 'device' AND "external_id" LIKE 'periphery:%';--> statement-breakpoint
DELETE FROM "external_objects" WHERE "provider" = 'tanss' AND "object_type" = 'device' AND "external_id" LIKE 'periphery:%';--> statement-breakpoint
ALTER TABLE "integration_device_roles" DROP COLUMN "periphery";
