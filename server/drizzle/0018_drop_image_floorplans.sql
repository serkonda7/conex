-- The image floor plans (a marked attachment with areas, markers and a
-- calibration) are replaced by the drawn floor plans; their images stay attachments.
DROP TABLE "floorplan_areas" CASCADE;--> statement-breakpoint
DROP TABLE "floorplan_calibrations" CASCADE;--> statement-breakpoint
DROP TABLE "floorplan_placements" CASCADE;--> statement-breakpoint
ALTER TABLE "attachments" DROP CONSTRAINT "attachments_floorplan_owner_check";--> statement-breakpoint
DROP INDEX "attachments_site_floorplan_idx";--> statement-breakpoint
DROP INDEX "attachments_location_floorplan_idx";--> statement-breakpoint
ALTER TABLE "attachments" DROP COLUMN "is_floorplan";