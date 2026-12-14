/**
 * Printable documents. The server builds a `DocumentModel` (`server/src/documents`)
 * and the client only draws it (`client/src/pages/print`).
 */
import * as v from 'valibot'
import type { ElevationResponse, FloorplanDrawingJson } from '../schemas'

export const DOCUMENT_KINDS = [
	'rack_sheet',
	'site_doc',
	'room_sheet',
	'panel_sheet',
	'msp_report',
	'backup_plan',
	'bcm_concept',
] as const
export const DocumentKindSchema = v.picklist(DOCUMENT_KINDS)
export type DocumentKind = v.InferOutput<typeof DocumentKindSchema>

export const DOCUMENT_LANGUAGES = ['de', 'en'] as const
export const DocumentLanguageSchema = v.picklist(DOCUMENT_LANGUAGES)
export type DocumentLanguage = v.InferOutput<typeof DocumentLanguageSchema>

/** Query options every kind takes; a kind's own options extend these. */
export const DocumentOptionsSchema = v.object({
	lang: v.optional(DocumentLanguageSchema, 'de'),
})
export type DocumentOptions = v.InferOutput<typeof DocumentOptionsSchema>

/** Selectable parts of the site documentation; cover and contents are always in. */
export const SITE_DOC_SECTIONS = [
	'contacts',
	'locations',
	'rooms',
	'inventory',
	'cabling',
	'vms',
	'changes',
] as const
export type SiteDocSection = (typeof SITE_DOC_SECTIONS)[number]

export const ELEVATION_OPTIONS = ['both', 'front'] as const

export const SITE_DOC_DEFAULT_DAYS = 30

export const SiteDocOptionsSchema = v.object({
	...DocumentOptionsSchema.entries,
	/** Comma separated `SITE_DOC_SECTIONS`. */
	sections: v.optional(
		v.pipe(
			v.string(),
			v.transform((value: string) => value.split(',').filter(Boolean)),
			v.array(v.picklist(SITE_DOC_SECTIONS)),
		),
		SITE_DOC_SECTIONS.join(','),
	),
	elevations: v.optional(v.picklist(ELEVATION_OPTIONS), 'both'),
	/** Changes period of the appendix. */
	days: v.optional(
		v.pipe(
			v.string(),
			v.regex(/^\d{1,4}$/),
			v.transform(Number),
			v.minValue(1, 'days must be at least 1'),
		),
		String(SITE_DOC_DEFAULT_DAYS),
	),
})
export type SiteDocOptions = v.InferOutput<typeof SiteDocOptionsSchema>

/**
 * Text chapters a document is written with, per tenant (`document_texts`,
 * edited on the tenant page). Append kinds only: they are stored.
 */
export const DOCUMENT_TEXT_KINDS = ['backup_plan', 'bcm_concept'] as const
export const DocumentTextKindSchema = v.picklist(DOCUMENT_TEXT_KINDS)
export type DocumentTextKind = v.InferOutput<typeof DocumentTextKindSchema>

/** Section keys of the backup and restore plan, in document order. */
export const BACKUP_PLAN_SECTIONS = [
	'introduction',
	'backup_strategy',
	'restore_procedure',
	'notes',
] as const

/** Section keys of the BCM concept, in document order. */
export const BCM_CONCEPT_SECTIONS = [
	'introduction',
	'scope',
	'critical_processes',
	'emergency_organisation',
	'escalation',
	'recovery_strategy',
	'communication',
	'tests_and_reviews',
] as const

/** Section keys per kind; builders and the editor both read them from here. */
export const DOCUMENT_TEXT_SECTIONS: Record<DocumentTextKind, readonly string[]> = {
	backup_plan: BACKUP_PLAN_SECTIONS,
	bcm_concept: BCM_CONCEPT_SECTIONS,
}

export type DocumentTextSection =
	(typeof BACKUP_PLAN_SECTIONS)[number] | (typeof BCM_CONCEPT_SECTIONS)[number]

/** Every section key of any kind (the route validates a pair with its kind). */
export const DocumentTextSectionSchema = v.picklist([
	...new Set([...BACKUP_PLAN_SECTIONS, ...BCM_CONCEPT_SECTIONS]),
] as [DocumentTextSection, ...DocumentTextSection[]])

/** Body of one section: Markdown. Empty deletes the section's text. */
export const DOCUMENT_TEXT_MAX_LENGTH = 50_000
export const DocumentTextBodySchema = v.object({
	body: v.pipe(v.string(), v.maxLength(DOCUMENT_TEXT_MAX_LENGTH)),
})
export type DocumentTextBody = v.InferOutput<typeof DocumentTextBodySchema>

/** The month before `now` in Europe/Berlin, `YYYY-MM`. */
export function previousMonth(now: Date = new Date()): string {
	const [year, month] = new Intl.DateTimeFormat('en-CA', {
		timeZone: 'Europe/Berlin',
		year: 'numeric',
		month: '2-digit',
	})
		.format(now)
		.split('-')
		.map(Number)
	return new Date(Date.UTC(year ?? 1970, (month ?? 1) - 2, 1)).toISOString().slice(0, 7)
}

export const MspReportOptionsSchema = v.object({
	...DocumentOptionsSchema.entries,
	/** Month the report is about, `YYYY-MM`. */
	period: v.optional(
		v.pipe(v.string(), v.regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'period must be YYYY-MM')),
		() => previousMonth(),
	),
})
export type MspReportOptions = v.InferOutput<typeof MspReportOptionsSchema>

export const DocumentParamsSchema = v.object({
	kind: DocumentKindSchema,
	id: v.pipe(v.string(), v.regex(/^[1-9]\d{0,9}$/), v.transform(Number)),
})

/**
 * Message keys builders may use; the client's `t()` translates them in the
 * document language, so each needs an entry in `client/src/i18n`.
 */
export const DOCUMENT_MESSAGE_KEYS = [
	'entity.rack.one',
	'document.roomSheet',
	'document.panelSheet',
	'document.partOf',
	'document.noFloorPlan',
	'document.outlets',
	'document.outlet',
	'document.switchPort',
	'document.connectedDevice',
	'document.desks',
	'document.desk',
	'document.employees',
	'common.name',
	'common.type',
	'common.unitPosition',
	'document.rackPosition',
	'entity.location.one',
	'entity.site.one',
	'entity.tenant.one',
	'entity.deviceRole.one',
	'document.rackSheet',
	'document.elevation',
	'document.devices',
	'document.noDevices',
	'document.patchPanels',
	'document.position',
	'document.managementIp',
	'document.ports',
	'document.rackType',
	'document.height',
	'document.onShelf',
	'document.siteDoc',
	'document.customer',
	'document.customerNumber',
	'document.date',
	'document.version',
	'document.author',
	'document.contents',
	'document.contactsSection',
	'document.address',
	'document.website',
	'document.phones',
	'document.emails',
	'document.locations',
	'document.noLocations',
	'document.description',
	'document.roomsSection',
	'document.noRacks',
	'document.noRoom',
	'document.inventory',
	'document.serial',
	'document.ipAddresses',
	'document.status',
	'document.managedBundle',
	'document.cabling',
	'document.noOutlets',
	'document.noPanels',
	'document.port',
	'document.frontPeer',
	'document.rearPeer',
	'document.vms',
	'document.host',
	'document.appendix',
	'document.changes',
	'document.noChanges',
	'document.changesTruncated',
	'document.user',
	'document.action',
	'document.object',
	'document.exportInfo',
	'document.exportedAt',
	'document.sections',
	'document.elevations',
	'document.elevationsFront',
	'document.elevationsBoth',
	'document.period',
	'document.periodDays',
	'document.mspReport',
	'document.reportPeriod',
	'document.summary',
	'document.periodRunning',
	'document.noData',
	'document.vsPrevious',
	'document.count',
	'document.tickets',
	'document.ticketsNew',
	'document.ticketsClosed',
	'document.ticketsOpen',
	'document.ticketsPerWeek',
	'document.ticketsByStatus',
	'document.ticketsByType',
	'document.ticketsByPriority',
	'document.ticket',
	'document.ticketTitle',
	'document.closedOn',
	'document.noTickets',
	'document.noClosedTickets',
	'document.ticketsBasis',
	'document.ticketsNotLinked',
	'document.ticketsFailed',
	'document.ticketsTruncated',
	'document.backup',
	'document.backupJobsOk',
	'document.backupState',
	'document.backupOutdated',
	'document.backupSystem',
	'document.backupJob',
	'document.backupStatus',
	'document.lastBackup',
	'document.backupSize',
	'document.noBackups',
	'document.noBackupReport',
	'document.billing',
	'document.billingLots',
	'document.billingLine',
	'document.lots',
	'document.previousLots',
	'document.billingAsOf',
	'document.billingPreliminary',
	'document.noBilling',
	'document.inventoryChanges',
	'document.changesTotal',
	'document.changesPerWeek',
	'document.changesRetention',
	'document.syncErrors',
	'document.noSyncErrors',
	'document.syncSystem',
	'document.syncMessage',
	'document.syncGeneral',
	'document.backupPlan',
	'document.bcmConcept',
	'document.backupPlanNoTexts',
	'document.bcmNoTexts',
	'document.systemsOverview',
	'document.restoreOrderShort',
	'document.rto',
	'document.rpo',
	'document.rtoRpoLegend',
	'document.whoToCall',
	'document.remarks',
	'document.noRestorePlans',
	'document.unplannedSystems',
	'document.unplannedNotice',
	'document.backupStatusSection',
	'document.backupStatusBasis',
	'document.reportDate',
	'document.restoreOrder',
	'document.restoreOrderNotice',
	'document.restoreOrderReference',
	'document.noContacts',
	'document.criticalSystems',
	'document.criticalSystemsNotice',
	'document.escalationMatrix',
	'document.escalationNotice',
	'document.function',
	'document.phone',
	'document.mobile',
	'document.serviceLevels',
	'document.serviceLevel',
	'document.serviceHours',
	'document.holidays',
	'document.priority',
	'document.responseTime',
	'document.resolutionTime',
	'document.clock',
	'document.bestEffort',
	'document.aroundTheClock',
	'document.withinServiceHours',
	'entity.device.one',
	'document.vmShort',
	'docText.sec.introduction',
	'docText.sec.scope',
	'docText.sec.critical_processes',
	'docText.sec.emergency_organisation',
	'docText.sec.escalation',
	'docText.sec.recovery_strategy',
	'docText.sec.communication',
	'docText.sec.tests_and_reviews',
	'docText.sec.backup_strategy',
	'docText.sec.restore_procedure',
	'docText.sec.notes',
] as const
export type DocumentMessageKey = (typeof DOCUMENT_MESSAGE_KEYS)[number]

/** Verbatim data, or a message key the client translates. */
export const DocumentTextSchema = v.union([
	v.string(),
	v.object({
		key: v.picklist(DOCUMENT_MESSAGE_KEYS),
		params: v.optional(v.record(v.string(), v.union([v.string(), v.number()]))),
	}),
	// An enum value the client labels (`i18n/labels.ts`).
	v.object({
		label: v.picklist([
			'location_type',
			'device_status',
			'change_action',
			'change_object',
			'integration_provider',
			'holiday_region',
		]),
		value: v.string(),
	}),
	// A billed line: a metric, with its custom name or summed field.
	v.object({ billing_line: v.string(), name: v.string() }),
	// A device role: built-in ones (`role_key` set) are localized.
	v.object({ role: v.string(), role_key: v.nullable(v.string()) }),
])
export type DocumentText = v.InferOutput<typeof DocumentTextSchema>

export type DocumentOrientation = 'portrait' | 'landscape'

export interface SectionBlock {
	type: 'section'
	heading?: DocumentText
	level: 1 | 2 | 3
	/** Listed in the table of contents. */
	toc?: boolean
	/** Starts on a new page. */
	break_before?: boolean
	blocks: Block[]
}

/** Blocks side by side; only for content that fits on one page. */
export interface ColumnsBlock {
	type: 'columns'
	columns: Block[][]
	/** Relative column widths; two equal columns without. */
	widths?: number[]
}

export interface KeyValuesBlock {
	type: 'key_values'
	items: { label: DocumentText; value: DocumentText }[]
}

export interface TableColumn {
	label: DocumentText
	align?: 'left' | 'right'
	/** Short values that must not break (durations, numbers). */
	nowrap?: boolean
}

export interface TableBlock {
	type: 'table'
	columns: TableColumn[]
	rows: DocumentText[][]
	/** Shown instead of a table without rows. */
	empty?: DocumentText
}

export interface RackElevationBlock {
	type: 'rack_elevation'
	name: string
	faces: ('front' | 'rear')[]
	elevation: ElevationResponse
	/** Tallest the unit rows get on the page, mm; a full page without. */
	max_height_mm?: number
}

export interface NoticeBlock {
	type: 'notice'
	tone: 'info' | 'warning'
	text: DocumentText
}

export interface MarkdownBlock {
	type: 'markdown'
	text: string
}

export interface ContactsBlock {
	type: 'contacts'
	contacts: { name: string; role?: string; emails: string[]; phones: string[] }[]
}

export interface ImageBlock {
	type: 'image'
	/** Same-origin URL. */
	src: string
	alt: DocumentText
	caption?: DocumentText
}

/** A rectangle on a floor plan's sheet, cm. */
export interface FloorplanView {
	x: number
	y: number
	width: number
	height: number
}

/** A drawn floor plan, read-only: the whole sheet or a section of it. */
export interface FloorplanBlock {
	type: 'floorplan'
	/** Owner of the plan (site or location), for the accessible name. */
	name: string
	/** Snapshot of the plan; markers outside the requester's scope are left out. */
	drawing: FloorplanDrawingJson
	/** Section shown; the whole sheet without. */
	view?: FloorplanView
	/** Tallest the figure gets on the page, mm. */
	max_height_mm?: number
}

/** One side of a panel port: what its cable leads to. */
export interface PanelPortSide {
	/** Port name on the panel. */
	name: string
	/** Directly cabled port, `device port`; `null` when free or hidden. */
	peer: string | null
	/** Where the circuit ends behind further panels, `device port`. */
	end: string | null
}

export interface PanelPortCell {
	/** 1-based rear port number (`3`), `3/2` for a position of a multi-position port. */
	number: string
	front: PanelPortSide | null
	rear: PanelPortSide
	/** Name of the jack the outlet sits in. */
	jack: string | null
	/** Room the installation cable ends in. */
	room: string | null
	/** The switch port the circuit ends on, `switch port`. */
	switch_port: string | null
}

/** The jacks and ports of a patch panel as a grid. */
export interface PanelPortsBlock {
	type: 'panel_ports'
	ports: PanelPortCell[]
}

/** Title page without running header and footer; shows the header's logos. */
export interface CoverBlock {
	type: 'cover'
	title: DocumentText
	subject: string
	items: { label: DocumentText; value: DocumentText }[]
}

/** Table of contents of all sections marked `toc`, with page numbers. */
export interface TocBlock {
	type: 'toc'
	heading: DocumentText
}

/** A row of headline figures. */
export interface KpiBlock {
	type: 'kpi'
	tiles: {
		label: DocumentText
		value: DocumentText
		unit?: DocumentText
		/** Change against an earlier period, or what the value is part of. */
		delta?: DocumentText
		tone?: 'neutral' | 'good' | 'warning'
	}[]
}

/** Bars and lines over shared categories, on one axis; values are not negative. */
export interface ChartBlock {
	type: 'chart'
	title: DocumentText
	categories: DocumentText[]
	/** At most three: they differ by fill or dash, not by colour. */
	series: { label: DocumentText; kind: 'bar' | 'line'; values: number[] }[]
}

export type Block =
	| KpiBlock
	| ChartBlock
	| CoverBlock
	| TocBlock
	| SectionBlock
	| ColumnsBlock
	| KeyValuesBlock
	| TableBlock
	| RackElevationBlock
	| FloorplanBlock
	| PanelPortsBlock
	| NoticeBlock
	| MarkdownBlock
	| ContactsBlock
	| ImageBlock

const FaceSchema = v.picklist(['front', 'rear'])

const PanelPortSideSchema = v.object({
	name: v.string(),
	peer: v.nullable(v.string()),
	end: v.nullable(v.string()),
})

export const BlockSchema: v.GenericSchema<Block> = v.variant('type', [
	v.object({
		type: v.literal('cover'),
		title: DocumentTextSchema,
		subject: v.string(),
		items: v.array(v.object({ label: DocumentTextSchema, value: DocumentTextSchema })),
	}),
	v.object({ type: v.literal('toc'), heading: DocumentTextSchema }),
	v.object({
		type: v.literal('section'),
		heading: v.optional(DocumentTextSchema),
		level: v.picklist([1, 2, 3]),
		toc: v.optional(v.boolean()),
		break_before: v.optional(v.boolean()),
		blocks: v.lazy(() => v.array(BlockSchema)),
	}),
	v.object({
		type: v.literal('columns'),
		columns: v.lazy(() => v.array(v.array(BlockSchema))),
		widths: v.optional(v.array(v.number())),
	}),
	v.object({
		type: v.literal('key_values'),
		items: v.array(v.object({ label: DocumentTextSchema, value: DocumentTextSchema })),
	}),
	v.object({
		type: v.literal('table'),
		columns: v.array(
			v.object({
				label: DocumentTextSchema,
				align: v.optional(v.picklist(['left', 'right'])),
				nowrap: v.optional(v.boolean()),
			}),
		),
		rows: v.array(v.array(DocumentTextSchema)),
		empty: v.optional(DocumentTextSchema),
	}),
	v.object({
		type: v.literal('rack_elevation'),
		name: v.string(),
		faces: v.array(FaceSchema),
		max_height_mm: v.optional(v.number()),
		// Server-built, see `ElevationResponse`.
		elevation: v.custom<ElevationResponse>(
			(value) => typeof value === 'object' && value !== null,
		),
	}),
	v.object({
		type: v.literal('floorplan'),
		name: v.string(),
		// Server-built, see `FloorplanDrawingJson`.
		drawing: v.custom<FloorplanDrawingJson>(
			(value) => typeof value === 'object' && value !== null,
		),
		view: v.optional(
			v.object({ x: v.number(), y: v.number(), width: v.number(), height: v.number() }),
		),
		max_height_mm: v.optional(v.number()),
	}),
	v.object({
		type: v.literal('panel_ports'),
		ports: v.array(
			v.object({
				number: v.string(),
				front: v.nullable(PanelPortSideSchema),
				rear: PanelPortSideSchema,
				jack: v.nullable(v.string()),
				room: v.nullable(v.string()),
				switch_port: v.nullable(v.string()),
			}),
		),
	}),
	v.object({
		type: v.literal('notice'),
		tone: v.picklist(['info', 'warning']),
		text: DocumentTextSchema,
	}),
	v.object({ type: v.literal('markdown'), text: v.string() }),
	v.object({
		type: v.literal('kpi'),
		tiles: v.array(
			v.object({
				label: DocumentTextSchema,
				value: DocumentTextSchema,
				unit: v.optional(DocumentTextSchema),
				delta: v.optional(DocumentTextSchema),
				tone: v.optional(v.picklist(['neutral', 'good', 'warning'])),
			}),
		),
	}),
	v.object({
		type: v.literal('chart'),
		title: DocumentTextSchema,
		categories: v.array(DocumentTextSchema),
		series: v.pipe(
			v.array(
				v.object({
					label: DocumentTextSchema,
					kind: v.picklist(['bar', 'line']),
					values: v.array(v.pipe(v.number(), v.minValue(0))),
				}),
			),
			v.maxLength(3),
		),
	}),
	v.object({
		type: v.literal('contacts'),
		contacts: v.array(
			v.object({
				name: v.string(),
				role: v.optional(v.string()),
				emails: v.array(v.string()),
				phones: v.array(v.string()),
			}),
		),
	}),
	v.object({
		type: v.literal('image'),
		src: v.string(),
		alt: DocumentTextSchema,
		caption: v.optional(DocumentTextSchema),
	}),
])

export const DocumentModelSchema = v.object({
	kind: DocumentKindSchema,
	title: DocumentTextSchema,
	/** Name of the documented object, after the title (also the PDF file name). */
	subject: v.string(),
	/** Milliseconds since the epoch. */
	generated_at: v.number(),
	language: DocumentLanguageSchema,
	orientation: v.picklist(['portrait', 'landscape']),
	header: v.object({
		tenant_name: v.nullable(v.string()),
		site_name: v.nullable(v.string()),
		/** Tenant whose logo shows, when it differs from the object's scope tenant. */
		tenant_id: v.optional(v.nullable(v.number())),
		/** Logo attachment ids, filled for every kind after building. */
		logos: v.optional(
			v.object({ msp: v.nullable(v.number()), tenant: v.nullable(v.number()) }),
		),
	}),
	blocks: v.array(BlockSchema),
})
export type DocumentModel = v.InferOutput<typeof DocumentModelSchema>
