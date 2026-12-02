ALTER TABLE "locations" ADD COLUMN "level" integer;--> statement-breakpoint
-- The storey moves from the floor plan to its location.
UPDATE "locations" SET "level" = "floorplan_drawings"."level"
FROM "floorplan_drawings"
WHERE "floorplan_drawings"."location_id" = "locations"."id"
	AND "floorplan_drawings"."level" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "floorplan_drawings" DROP COLUMN "level";
