ALTER TABLE "document_templates" ADD COLUMN "landscape" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- The former built-in rack, room and patch panel overviews, now editable templates.
-- A template that already has the name keeps it; the new one gets a suffix.
INSERT INTO "document_templates" ("name", "description", "cover", "toc", "numbered", "landscape", "sections")
SELECT
	CASE WHEN EXISTS (SELECT 1 FROM "document_templates" WHERE "name" = 'Rackübersicht')
		THEN 'Rackübersicht (Standard)' ELSE 'Rackübersicht' END,
	'Rackansicht, Geräte und Patchfelder eines Racks.',
	false,
	false,
	false,
	true,
	'[
		{"key": "rack", "heading": "Rack und Geräte", "level": 1, "text": "none", "template": "", "help": "", "blocks": ["rack_info", "rack_elevation", "rack_devices"]}
	]'::jsonb;--> statement-breakpoint
INSERT INTO "document_templates" ("name", "description", "cover", "toc", "numbered", "landscape", "sections")
SELECT
	CASE WHEN EXISTS (SELECT 1 FROM "document_templates" WHERE "name" = 'Raumübersicht')
		THEN 'Raumübersicht (Standard)' ELSE 'Raumübersicht' END,
	'Grundriss, Racks, Dosen, Geräte und Arbeitsplätze eines Raums.',
	false,
	false,
	false,
	true,
	'[
		{"key": "room", "heading": "Raum und Ausstattung", "level": 1, "text": "none", "template": "", "help": "", "blocks": ["room_info", "room_plan", "room_racks", "room_outlets", "room_devices", "room_desks"]}
	]'::jsonb;--> statement-breakpoint
INSERT INTO "document_templates" ("name", "description", "cover", "toc", "numbered", "landscape", "sections")
SELECT
	CASE WHEN EXISTS (SELECT 1 FROM "document_templates" WHERE "name" = 'Patchfeldübersicht')
		THEN 'Patchfeldübersicht (Standard)' ELSE 'Patchfeldübersicht' END,
	'Belegung aller Ports eines Patchfelds.',
	false,
	false,
	false,
	true,
	'[
		{"key": "panel", "heading": "Portbelegung", "level": 1, "text": "none", "template": "", "help": "", "blocks": ["panel_info", "panel_ports"]}
	]'::jsonb;
