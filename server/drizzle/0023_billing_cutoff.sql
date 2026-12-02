-- The billing cutoff also takes "last_friday" next to a day of month, so it
-- becomes text ("1"–"28" or "last_friday"; null = the last day of the month).
ALTER TABLE "global_settings" RENAME COLUMN "billing_cutoff_day" TO "billing_cutoff";--> statement-breakpoint
ALTER TABLE "global_settings" ALTER COLUMN "billing_cutoff" SET DATA TYPE text USING "billing_cutoff"::text;
