-- Site and location of a device follow its placement: a rack gives both, a
-- location gives its site. Repairs rows that drifted (e.g. a rack moved to
-- another location without its devices).
UPDATE "devices" SET "site_id" = "racks"."site_id", "location_id" = "racks"."location_id"
FROM "racks"
WHERE "racks"."id" = "devices"."rack_id"
	AND ("devices"."site_id" IS DISTINCT FROM "racks"."site_id"
		OR "devices"."location_id" IS DISTINCT FROM "racks"."location_id");--> statement-breakpoint
UPDATE "devices" SET "site_id" = "locations"."site_id"
FROM "locations"
WHERE "locations"."id" = "devices"."location_id"
	AND "devices"."rack_id" IS NULL
	AND "devices"."site_id" IS DISTINCT FROM "locations"."site_id";
