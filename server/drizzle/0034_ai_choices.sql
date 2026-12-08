ALTER TABLE "global_settings" ADD COLUMN "ai_effort" text;--> statement-breakpoint
ALTER TABLE "global_settings" ADD COLUMN "ai_choices" jsonb DEFAULT '[]'::jsonb NOT NULL;