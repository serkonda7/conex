ALTER TABLE "billing_counts" ALTER COLUMN "carried" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "billing_counts" ALTER COLUMN "carried" SET DATA TYPE boolean USING ("carried" <> 0);--> statement-breakpoint
ALTER TABLE "billing_counts" ALTER COLUMN "carried" SET DEFAULT false;--> statement-breakpoint
ALTER TABLE "calendar_sync_config" ALTER COLUMN "enabled" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "calendar_sync_config" ALTER COLUMN "enabled" SET DATA TYPE boolean USING ("enabled" <> 0);--> statement-breakpoint
ALTER TABLE "calendar_sync_config" ALTER COLUMN "enabled" SET DEFAULT false;--> statement-breakpoint
ALTER TABLE "calendar_sync_mappings" ALTER COLUMN "enabled" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "calendar_sync_mappings" ALTER COLUMN "enabled" SET DATA TYPE boolean USING ("enabled" <> 0);--> statement-breakpoint
ALTER TABLE "calendar_sync_mappings" ALTER COLUMN "enabled" SET DEFAULT true;--> statement-breakpoint
ALTER TABLE "device_roles" ALTER COLUMN "can_host_vms" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "device_roles" ALTER COLUMN "can_host_vms" SET DATA TYPE boolean USING ("can_host_vms" <> 0);--> statement-breakpoint
ALTER TABLE "device_roles" ALTER COLUMN "can_host_vms" SET DEFAULT false;--> statement-breakpoint
ALTER TABLE "devices" ALTER COLUMN "backed_up" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "devices" ALTER COLUMN "backed_up" SET DATA TYPE boolean USING ("backed_up" <> 0);--> statement-breakpoint
ALTER TABLE "devices" ALTER COLUMN "backed_up" SET DEFAULT false;--> statement-breakpoint
ALTER TABLE "employees" ALTER COLUMN "active" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "employees" ALTER COLUMN "active" SET DATA TYPE boolean USING ("active" <> 0);--> statement-breakpoint
ALTER TABLE "employees" ALTER COLUMN "active" SET DEFAULT true;--> statement-breakpoint
ALTER TABLE "integrations" ALTER COLUMN "enabled" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "integrations" ALTER COLUMN "enabled" SET DATA TYPE boolean USING ("enabled" <> 0);--> statement-breakpoint
ALTER TABLE "integrations" ALTER COLUMN "enabled" SET DEFAULT true;--> statement-breakpoint
ALTER TABLE "interfaces" ALTER COLUMN "connected" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "interfaces" ALTER COLUMN "connected" SET DATA TYPE boolean USING ("connected" <> 0);--> statement-breakpoint
ALTER TABLE "interfaces" ALTER COLUMN "connected" SET DEFAULT false;--> statement-breakpoint
ALTER TABLE "interfaces" ALTER COLUMN "enabled" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "interfaces" ALTER COLUMN "enabled" SET DATA TYPE boolean USING ("enabled" <> 0);--> statement-breakpoint
ALTER TABLE "interfaces" ALTER COLUMN "enabled" SET DEFAULT true;--> statement-breakpoint
ALTER TABLE "interfaces" ALTER COLUMN "patched" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "interfaces" ALTER COLUMN "patched" SET DATA TYPE boolean USING ("patched" <> 0);--> statement-breakpoint
ALTER TABLE "interfaces" ALTER COLUMN "patched" SET DEFAULT true;--> statement-breakpoint
ALTER TABLE "service_level_targets" ALTER COLUMN "around_the_clock" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "service_level_targets" ALTER COLUMN "around_the_clock" SET DATA TYPE boolean USING ("around_the_clock" <> 0);--> statement-breakpoint
ALTER TABLE "service_level_targets" ALTER COLUMN "around_the_clock" SET DEFAULT false;--> statement-breakpoint
ALTER TABLE "shelves" ALTER COLUMN "mount_usable" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "shelves" ALTER COLUMN "mount_usable" SET DATA TYPE boolean USING ("mount_usable" <> 0);--> statement-breakpoint
ALTER TABLE "shelves" ALTER COLUMN "mount_usable" SET DEFAULT false;--> statement-breakpoint
ALTER TABLE "virtual_machines" ALTER COLUMN "backed_up" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "virtual_machines" ALTER COLUMN "backed_up" SET DATA TYPE boolean USING ("backed_up" <> 0);--> statement-breakpoint
ALTER TABLE "virtual_machines" ALTER COLUMN "backed_up" SET DEFAULT false;