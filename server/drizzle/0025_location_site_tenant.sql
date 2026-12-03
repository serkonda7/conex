-- Locations belong to the tenant of their site.
UPDATE "locations" SET "tenant_id" = "sites"."tenant_id"
FROM "sites"
WHERE "sites"."id" = "locations"."site_id"
	AND "locations"."tenant_id" IS DISTINCT FROM "sites"."tenant_id";--> statement-breakpoint
-- Only floors have a storey.
UPDATE "locations" SET "level" = NULL WHERE "type" <> 'floor' AND "level" IS NOT NULL;
