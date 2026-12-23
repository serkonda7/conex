ALTER TABLE "document_templates" ADD COLUMN "page_breaks" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- The former built-in network documentation and monthly report, now editable templates.
-- A template that already has the name keeps it; the new one gets a suffix.
INSERT INTO "document_templates" ("name", "description", "numbered", "page_breaks", "sections")
SELECT
	CASE WHEN EXISTS (SELECT 1 FROM "document_templates" WHERE "name" = 'Netzwerkdokumentation')
		THEN 'Netzwerkdokumentation (Standard)' ELSE 'Netzwerkdokumentation' END,
	'Vollständige Dokumentation eines Standorts.',
	false,
	true,
	'[
		{"key": "contacts", "heading": "Kunde und Ansprechpartner", "level": 1, "text": "none", "template": "", "help": "", "blocks": ["tenant_info", "site_info", "contacts"]},
		{"key": "locations", "heading": "Bereiche", "level": 1, "text": "none", "template": "", "help": "", "blocks": ["site_locations"]},
		{"key": "rooms", "heading": "Grundrisse und Racks", "level": 1, "text": "none", "template": "", "help": "", "blocks": ["site_rooms"]},
		{"key": "inventory", "heading": "Geräteinventar", "level": 1, "text": "none", "template": "", "help": "", "blocks": ["site_inventory"]},
		{"key": "cabling", "heading": "Verkabelung", "level": 1, "text": "none", "template": "", "help": "", "blocks": ["site_cabling"]},
		{"key": "vms", "heading": "Virtuelle Maschinen", "level": 1, "text": "none", "template": "", "help": "", "blocks": ["site_vms"]},
		{"key": "appendix", "heading": "Anhang", "level": 1, "text": "none", "template": "", "help": "", "blocks": ["site_changes", "export_info"]}
	]'::jsonb;--> statement-breakpoint
INSERT INTO "document_templates" ("name", "description", "numbered", "page_breaks", "sections")
SELECT
	CASE WHEN EXISTS (SELECT 1 FROM "document_templates" WHERE "name" = 'Monatsbericht')
		THEN 'Monatsbericht (Standard)' ELSE 'Monatsbericht' END,
	'Tickets, Datensicherung, Managed Services und Änderungen eines Monats.',
	false,
	false,
	'[
		{"key": "summary", "heading": "Zusammenfassung", "level": 1, "text": "none", "template": "", "help": "", "blocks": ["report_summary"]},
		{"key": "tickets", "heading": "Support-Tickets", "level": 1, "text": "none", "template": "", "help": "", "blocks": ["report_tickets"]},
		{"key": "backup", "heading": "Datensicherung", "level": 1, "text": "none", "template": "", "help": "", "blocks": ["report_backup"]},
		{"key": "billing", "heading": "Managed Services", "level": 1, "text": "none", "template": "", "help": "", "blocks": ["report_billing"]},
		{"key": "changes", "heading": "Änderungen an der IT-Dokumentation", "level": 1, "text": "none", "template": "", "help": "", "blocks": ["report_changes"]},
		{"key": "sync", "heading": "Fehler beim Datenabgleich", "level": 1, "text": "none", "template": "", "help": "", "blocks": ["report_sync"]}
	]'::jsonb;
