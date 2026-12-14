ALTER TABLE "attachments" DROP CONSTRAINT "attachments_owner_check";--> statement-breakpoint
ALTER TABLE "attachments" ADD COLUMN "tenant_id" integer;--> statement-breakpoint
ALTER TABLE "global_settings" ADD COLUMN "logo_attachment_id" integer;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "logo_attachment_id" integer;--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "global_settings" ADD CONSTRAINT "global_settings_logo_attachment_id_attachments_id_fk" FOREIGN KEY ("logo_attachment_id") REFERENCES "public"."attachments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_logo_attachment_id_attachments_id_fk" FOREIGN KEY ("logo_attachment_id") REFERENCES "public"."attachments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attachments_tenant_id_idx" ON "attachments" USING btree ("tenant_id");--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_owner_check" CHECK (num_nonnulls("attachments"."site_id", "attachments"."location_id", "attachments"."rack_id", "attachments"."tenant_id") <= 1);