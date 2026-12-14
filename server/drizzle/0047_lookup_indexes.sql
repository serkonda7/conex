DROP INDEX "audit_log_created_at_idx";--> statement-breakpoint
DROP INDEX "object_changes_created_at_idx";--> statement-breakpoint
DROP INDEX "object_changes_tenant_id_idx";--> statement-breakpoint
CREATE INDEX "audit_log_created_at_id_idx" ON "audit_log" USING btree ("created_at","id");--> statement-breakpoint
CREATE INDEX "interfaces_address_owner_idx" ON "interfaces" USING btree ("device_id") WHERE ("interfaces"."mac" is not null or "interfaces"."ip_mode" = 'static');--> statement-breakpoint
CREATE INDEX "object_changes_created_at_id_idx" ON "object_changes" USING btree ("created_at","id");--> statement-breakpoint
CREATE INDEX "object_changes_tenant_created_at_id_idx" ON "object_changes" USING btree ("tenant_id","created_at","id");--> statement-breakpoint
CREATE INDEX "vm_interfaces_address_owner_idx" ON "vm_interfaces" USING btree ("vm_id") WHERE ("vm_interfaces"."mac" is not null or "vm_interfaces"."ip_mode" = 'static');