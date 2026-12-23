ALTER TABLE "device_types" ADD COLUMN "key" text;--> statement-breakpoint
ALTER TABLE "device_types" ADD CONSTRAINT "device_types_key_unique" UNIQUE("key");--> statement-breakpoint
-- Built-in type for network devices of undetermined type (UniFi neighbor
-- import). An existing "Generisch" manufacturer and type are taken over.
INSERT INTO "manufacturers" ("name")
SELECT 'Generisch'
WHERE NOT EXISTS (SELECT 1 FROM "manufacturers" WHERE lower("name") = 'generisch');
--> statement-breakpoint
INSERT INTO "device_types" ("manufacturer_id", "model", "u_height", "is_full_depth", "default_device_role_id")
SELECT m."id", 'Unbekanntes Netzwerkgerät', 1, false,
	(SELECT "id" FROM "device_roles" WHERE "name" = 'Unknown' AND "key" IS NULL)
FROM "manufacturers" m
WHERE m."id" = (SELECT min("id") FROM "manufacturers" WHERE lower("name") = 'generisch')
ON CONFLICT ("manufacturer_id", "model") DO NOTHING;
--> statement-breakpoint
UPDATE "device_types" SET "key" = 'unknown-network-device'
WHERE "model" = 'Unbekanntes Netzwerkgerät'
	AND "manufacturer_id" = (SELECT min("id") FROM "manufacturers" WHERE lower("name") = 'generisch');
--> statement-breakpoint
INSERT INTO "device_type_interfaces" ("device_type_id", "prefix", "count", "kind")
SELECT t."id", 'LAN', 1, 'ethernet'
FROM "device_types" t
WHERE t."key" = 'unknown-network-device'
	AND NOT EXISTS (SELECT 1 FROM "device_type_interfaces" i WHERE i."device_type_id" = t."id");
