ALTER TABLE "tenant_contacts" DROP CONSTRAINT "tenant_contacts_tenant_employee_role_unique";--> statement-breakpoint
ALTER TABLE "tenant_contacts" DROP CONSTRAINT "tenant_contacts_contact_role_id_contact_roles_id_fk";--> statement-breakpoint
DROP INDEX "tenant_contacts_contact_role_id_idx";--> statement-breakpoint
ALTER TABLE "tenant_contacts" DROP COLUMN "contact_role_id";--> statement-breakpoint
DELETE FROM "tenant_contacts" "a" USING "tenant_contacts" "b"
	WHERE "a"."tenant_id" = "b"."tenant_id" AND "a"."employee_id" = "b"."employee_id" AND "a"."id" > "b"."id";--> statement-breakpoint
ALTER TABLE "tenant_contacts" ADD CONSTRAINT "tenant_contacts_tenant_employee_unique" UNIQUE("tenant_id","employee_id");--> statement-breakpoint
DROP TABLE "contact_roles";--> statement-breakpoint
DELETE FROM "object_changes" WHERE "object_type" = 'contact_role';
