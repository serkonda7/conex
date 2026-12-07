ALTER TABLE "saved_filters" RENAME COLUMN "filters" TO "items";--> statement-breakpoint
ALTER TABLE "saved_layouts" RENAME COLUMN "layouts" TO "items";--> statement-breakpoint
DROP INDEX "interfaces_device_id_idx";--> statement-breakpoint
CREATE INDEX "audit_log_event_idx" ON "audit_log" USING btree ("event");--> statement-breakpoint
CREATE INDEX "audit_log_user_id_idx" ON "audit_log" USING btree ("user_id") WHERE "audit_log"."user_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "billing_inputs_metric_lookup_idx" ON "billing_inputs" USING btree ("metric","tenant_id","bundle_id","period");--> statement-breakpoint
CREATE INDEX "object_changes_user_id_idx" ON "object_changes" USING btree ("user_id") WHERE "object_changes"."user_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "sessions_last_seen_at_idx" ON "sessions" USING btree ("last_seen_at");--> statement-breakpoint
CREATE INDEX "sync_runs_ok_idx" ON "sync_runs" USING btree ("provider","finished_at") WHERE "sync_runs"."state" = 'ok';--> statement-breakpoint
CREATE INDEX "sync_runs_running_idx" ON "sync_runs" USING btree ("state") WHERE "sync_runs"."state" = 'running';