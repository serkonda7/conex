CREATE TABLE "integration_device_roles" (
	"integration_id" integer NOT NULL,
	"device_role_id" integer NOT NULL,
	CONSTRAINT "integration_device_roles_integration_id_device_role_id_pk" PRIMARY KEY("integration_id","device_role_id")
);
--> statement-breakpoint
ALTER TABLE "integration_device_roles" ADD CONSTRAINT "integration_device_roles_integration_id_integrations_id_fk" FOREIGN KEY ("integration_id") REFERENCES "public"."integrations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration_device_roles" ADD CONSTRAINT "integration_device_roles_device_role_id_device_roles_id_fk" FOREIGN KEY ("device_role_id") REFERENCES "public"."device_roles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "integration_device_roles_device_role_id_idx" ON "integration_device_roles" USING btree ("device_role_id");