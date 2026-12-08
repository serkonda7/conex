ALTER TABLE "global_settings" RENAME COLUMN "ai_claude_model" TO "ai_model";--> statement-breakpoint
ALTER TABLE "global_settings" RENAME COLUMN "ai_effort" TO "ai_variant";--> statement-breakpoint
-- Claude models and efforts mean nothing to opencode: choose again.
UPDATE "global_settings" SET "ai_model" = NULL, "ai_variant" = NULL, "ai_choices" = '[]'::jsonb;
