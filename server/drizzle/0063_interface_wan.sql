ALTER TABLE "interfaces" ADD COLUMN "wan" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "interfaces" ADD COLUMN "wan_provider" text;