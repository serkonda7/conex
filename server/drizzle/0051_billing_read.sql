-- New permission `billing.read` (view the lot counts); `billing.manage` now
-- implies it, so every role holding `billing.manage` gets it too.
INSERT INTO "role_permissions" ("role_id", "permission")
SELECT "role_id", 'billing.read' FROM "role_permissions" WHERE "permission" = 'billing.manage'
ON CONFLICT DO NOTHING;
