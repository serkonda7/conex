-- New permission `external_links.view`: granted to every existing role so
-- links into external systems stay visible until an admin revokes them.
INSERT INTO "role_permissions" ("role_id", "permission")
SELECT "id", 'external_links.view' FROM "roles"
ON CONFLICT DO NOTHING;
