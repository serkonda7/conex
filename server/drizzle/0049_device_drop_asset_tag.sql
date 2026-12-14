ALTER TABLE "devices" DROP CONSTRAINT "devices_asset_tag_unique";--> statement-breakpoint
DROP INDEX "devices_asset_tag_trgm_idx";--> statement-breakpoint
ALTER TABLE "devices" DROP COLUMN "asset_tag";--> statement-breakpoint
UPDATE "external_objects" SET "data" = ("data" - 'asset_tag') || jsonb_build_object('device_id', "data"->'asset_tag') WHERE "object_type" = 'device' AND "data" ? 'asset_tag';
