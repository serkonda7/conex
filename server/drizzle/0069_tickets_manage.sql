-- `tickets.create` splits into `tickets.write` (open, read and comment tickets)
-- and `tickets.manage` (also read internal comments), cumulative like
-- view / edit / delete. Roles that also manage users get both, so the
-- administrator role keeps every permission.
INSERT INTO "role_permissions" ("role_id", "permission")
SELECT t."role_id", 'tickets.manage' FROM "role_permissions" t
JOIN "role_permissions" u ON u."role_id" = t."role_id" AND u."permission" = 'users.manage'
WHERE t."permission" = 'tickets.create'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
UPDATE "role_permissions" SET "permission" = 'tickets.write' WHERE "permission" = 'tickets.create';
