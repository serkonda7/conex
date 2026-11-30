-- Rule groups may name their flat rate (`presence`); each name is a line of
-- its own, so the line name joins the keys of counts and items.
ALTER TABLE "billing_counts" ADD COLUMN "line_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "billing_items" ADD COLUMN "line_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "billing_counts" DROP CONSTRAINT "billing_counts_period_tenant_id_bundle_id_metric_pk";--> statement-breakpoint
ALTER TABLE "billing_items" DROP CONSTRAINT "billing_items_period_tenant_id_bundle_id_metric_item_type_item_id_pk";--> statement-breakpoint
ALTER TABLE "billing_counts" ADD CONSTRAINT "billing_counts_period_tenant_id_bundle_id_metric_line_name_pk" PRIMARY KEY("period","tenant_id","bundle_id","metric","line_name");--> statement-breakpoint
ALTER TABLE "billing_items" ADD CONSTRAINT "billing_items_period_tenant_id_bundle_id_metric_line_name_item_type_item_id_pk" PRIMARY KEY("period","tenant_id","bundle_id","metric","line_name","item_type","item_id");
