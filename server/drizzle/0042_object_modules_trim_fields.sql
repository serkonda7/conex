-- Terra Cloud Backup keeps only the backup size, which none of the old fields held.
UPDATE "object_modules" SET "data" = '{}'::jsonb WHERE "module" = 'backup';--> statement-breakpoint
-- Rental: only start, term and end remain; the term is the whole months
-- from start to end, the end then follows from start and term.
UPDATE "object_modules" SET "data" = jsonb_build_object(
		'start_date', "data"->'start_date',
		'term_months', "t"."months",
		'end_date', CASE WHEN "t"."months" IS NULL THEN NULL
			ELSE to_jsonb(to_char(("data"->>'start_date')::date + make_interval(months => "t"."months"), 'YYYY-MM-DD')) END
	)
	FROM (
		SELECT "id", CASE
			WHEN jsonb_typeof("data"->'start_date') = 'string' AND jsonb_typeof("data"->'end_date') = 'string'
				AND ("data"->>'end_date')::date >= ("data"->>'start_date')::date
			THEN (extract(year FROM age(("data"->>'end_date')::date, ("data"->>'start_date')::date)) * 12
				+ extract(month FROM age(("data"->>'end_date')::date, ("data"->>'start_date')::date)))::integer
			END AS "months"
		FROM "object_modules" WHERE "module" = 'rental'
	) AS "t"
	WHERE "object_modules"."id" = "t"."id";
