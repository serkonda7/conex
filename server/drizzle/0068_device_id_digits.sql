-- Device IDs become six digits assigned in conex. Existing numeric IDs of up
-- to six digits keep their number (zero-padded), so printed labels stay valid;
-- other values, zero, and later duplicates after padding are cleared.
UPDATE "devices" SET "device_id" = NULL
WHERE "device_id" IS NOT NULL
	AND (regexp_replace("device_id", '\s', '', 'g') !~ '^[0-9]{1,6}$'
		OR regexp_replace("device_id", '\s', '', 'g')::integer = 0);
--> statement-breakpoint
UPDATE "devices" AS d SET "device_id" = NULL
WHERE d."device_id" IS NOT NULL
	AND EXISTS (
		SELECT 1 FROM "devices" AS o
		WHERE o."device_id" IS NOT NULL
			AND o."id" < d."id"
			AND regexp_replace(o."device_id", '\s', '', 'g')::integer
				= regexp_replace(d."device_id", '\s', '', 'g')::integer
	);
--> statement-breakpoint
UPDATE "devices" SET "device_id" = lpad(regexp_replace("device_id", '\s', '', 'g'), 6, '0')
WHERE "device_id" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE "global_settings" ADD COLUMN "next_device_id" integer;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_device_id_format" CHECK ("devices"."device_id" ~ '^[0-9]{6}$' AND "devices"."device_id" <> '000000');
