ALTER TABLE "locations" ADD CONSTRAINT "locations_id_tenant_id_unique" UNIQUE("id","tenant_id");--> statement-breakpoint
CREATE TABLE "employee_desks" (
	"employee_id" integer NOT NULL,
	"location_id" integer NOT NULL,
	"tenant_id" integer NOT NULL,
	CONSTRAINT "employee_desks_employee_id_location_id_pk" PRIMARY KEY("employee_id","location_id")
);
--> statement-breakpoint
ALTER TABLE "device_roles" ADD COLUMN "assignment" text;--> statement-breakpoint
ALTER TABLE "employee_desks" ADD CONSTRAINT "employee_desks_location_tenant_fk" FOREIGN KEY ("location_id","tenant_id") REFERENCES "public"."locations"("id","tenant_id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "employee_desks" ADD CONSTRAINT "employee_desks_employee_tenant_fk" FOREIGN KEY ("employee_id","tenant_id") REFERENCES "public"."employee_tenants"("employee_id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "employee_desks_location_id_idx" ON "employee_desks" USING btree ("location_id");
