-- Built-in `poe-injector` role: traces pass through its devices to the
-- device behind. A custom role already named like it becomes the built-in.
UPDATE "device_roles" SET "key" = 'poe-injector', "icon" = coalesce("icon", 'poe-injector')
WHERE "id" = (
	SELECT min("id") FROM "device_roles" WHERE lower("name") = 'poe injector' AND "key" IS NULL
)
AND NOT EXISTS (SELECT 1 FROM "device_roles" WHERE "key" = 'poe-injector');
--> statement-breakpoint
INSERT INTO "device_roles" ("name", "key", "icon")
SELECT 'PoE Injector', 'poe-injector', 'poe-injector'
WHERE NOT EXISTS (SELECT 1 FROM "device_roles" WHERE "key" = 'poe-injector')
AND NOT EXISTS (SELECT 1 FROM "device_roles" WHERE "name" = 'PoE Injector');
