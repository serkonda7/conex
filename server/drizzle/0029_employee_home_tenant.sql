ALTER TABLE "employees" ADD COLUMN "tenant_id" integer;--> statement-breakpoint
ALTER TABLE "employees" ADD COLUMN "whole_group" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Home tenant: the primary (first) membership.
UPDATE "employees" SET "tenant_id" = (
	SELECT "et"."tenant_id" FROM "employee_tenants" "et"
	WHERE "et"."employee_id" = "employees"."id"
	ORDER BY "et"."position", "et"."tenant_id" LIMIT 1
);--> statement-breakpoint
-- Whole group: also a member of another tenant of the home tenant's group.
UPDATE "employees" SET "whole_group" = true WHERE EXISTS (
	SELECT 1 FROM "employee_tenants" "et"
	JOIN "tenants" "t" ON "t"."id" = "et"."tenant_id"
	JOIN "tenants" "home" ON "home"."id" = "employees"."tenant_id"
	WHERE "et"."employee_id" = "employees"."id"
		AND "et"."tenant_id" <> "employees"."tenant_id"
		AND "t"."tenant_group_id" = "home"."tenant_group_id"
);--> statement-breakpoint
ALTER TABLE "employees" ALTER COLUMN "tenant_id" SET NOT NULL;--> statement-breakpoint
-- Memberships follow: the rest of the group joins, others leave unless still assigned.
INSERT INTO "employee_tenants" ("employee_id", "tenant_id", "position")
SELECT "e"."id", "t"."id", 1 FROM "employees" "e"
JOIN "tenants" "home" ON "home"."id" = "e"."tenant_id"
JOIN "tenants" "t" ON "t"."tenant_group_id" = "home"."tenant_group_id"
WHERE "e"."whole_group"
ON CONFLICT DO NOTHING;--> statement-breakpoint
DELETE FROM "employee_tenants" "et" USING "employees" "e", "tenants" "home", "tenants" "t"
WHERE "e"."id" = "et"."employee_id" AND "home"."id" = "e"."tenant_id" AND "t"."id" = "et"."tenant_id"
	AND "et"."tenant_id" <> "e"."tenant_id"
	AND NOT ("e"."whole_group" AND "t"."tenant_group_id" = "home"."tenant_group_id")
	AND NOT EXISTS (SELECT 1 FROM "device_employees" "d" WHERE "d"."employee_id" = "et"."employee_id" AND "d"."tenant_id" = "et"."tenant_id")
	AND NOT EXISTS (SELECT 1 FROM "virtual_machines" "v" WHERE "v"."employee_id" = "et"."employee_id" AND "v"."tenant_id" = "et"."tenant_id")
	AND NOT EXISTS (SELECT 1 FROM "employee_desks" "k" WHERE "k"."employee_id" = "et"."employee_id" AND "k"."tenant_id" = "et"."tenant_id");--> statement-breakpoint
UPDATE "employee_tenants" "et" SET "position" = "r"."position" FROM (
	SELECT "et2"."employee_id", "et2"."tenant_id",
		row_number() OVER (
			PARTITION BY "et2"."employee_id"
			ORDER BY ("et2"."tenant_id" = "e"."tenant_id") DESC, "t"."name", "t"."id"
		) - 1 AS "position"
	FROM "employee_tenants" "et2"
	JOIN "employees" "e" ON "e"."id" = "et2"."employee_id"
	JOIN "tenants" "t" ON "t"."id" = "et2"."tenant_id"
) "r"
WHERE "r"."employee_id" = "et"."employee_id" AND "r"."tenant_id" = "et"."tenant_id";--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "employees_tenant_id_idx" ON "employees" USING btree ("tenant_id");
