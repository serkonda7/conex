-- Sites (and their locations) always belong to a tenant. Tenant-less sites
-- are the operator's own: move them to the tenant "Internal" (created, not
-- billed, when missing).
WITH "existing" AS (
	SELECT "id" FROM "tenants" WHERE "name" = 'Internal' ORDER BY "id" LIMIT 1
), "created" AS (
	INSERT INTO "tenants" ("name", "billing_ignored")
	SELECT 'Internal', true
	WHERE EXISTS (SELECT 1 FROM "sites" WHERE "tenant_id" IS NULL)
		AND NOT EXISTS (SELECT 1 FROM "existing")
	RETURNING "id"
)
UPDATE "sites" SET "tenant_id" = (
	SELECT "id" FROM "existing" UNION ALL SELECT "id" FROM "created" LIMIT 1
)
WHERE "tenant_id" IS NULL;--> statement-breakpoint
UPDATE "locations" SET "tenant_id" = "sites"."tenant_id"
FROM "sites"
WHERE "sites"."id" = "locations"."site_id"
	AND "locations"."tenant_id" IS DISTINCT FROM "sites"."tenant_id";--> statement-breakpoint
ALTER TABLE "locations" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "sites" ALTER COLUMN "tenant_id" SET NOT NULL;
