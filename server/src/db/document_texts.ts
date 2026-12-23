/**
 * Per-customer section texts of the document templates (`document_texts`):
 * one Markdown body per template and section, written by hand on the text
 * modules page. The template builder reads them with `listDocumentTexts`. A
 * write is logged as a `document_text` change of the tenant; the documents'
 * revision history reads those entries (`documentTextRevisions`).
 */
import { Result } from 'better-result'
import { and, desc, eq, sql } from 'drizzle-orm'
import type { DocumentTextBody } from 'shared/src/documents'
import { document_texts, object_changes, tenants } from '../schema'
import { nowSeconds } from '../util/time'
import { logCreate, logDelete, logUpdate } from './changelog'
import { getDb } from './connection'
import { getDocumentTemplate } from './document_templates'
import { ConflictError, NotFoundError, ValidationError } from './errors'
import { tryWrite } from './list'

/** One stored section text. */
export type DocumentTextRow = typeof document_texts.$inferSelect

const TEXT_CHANGED = 'The text was changed in the meantime'

/**
 * Change-log snapshot: the section named `template / heading`, with its full
 * text, so an earlier one can be taken from the log.
 */
type DocumentTextSnapshot = DocumentTextRow & { name: string }

function snapshotOf(row: DocumentTextRow, name: string): DocumentTextSnapshot {
	return { ...row, name }
}

async function tenantExists(tenantId: number): Promise<boolean> {
	const rows = await getDb()
		.select({ id: tenants.id })
		.from(tenants)
		.where(eq(tenants.id, tenantId))
		.limit(1)
	return rows.length > 0
}

/** The text sections of a tenant for a template, in no particular order. */
export async function listDocumentTexts(
	tenantId: number,
	templateId: number,
): Promise<Result<DocumentTextRow[], Error>> {
	if (!(await tenantExists(tenantId))) {
		return Result.err(new NotFoundError('Tenant not found'))
	}
	return Result.ok(
		await getDb()
			.select()
			.from(document_texts)
			.where(
				and(
					eq(document_texts.tenant_id, tenantId),
					eq(document_texts.template_id, templateId),
				),
			),
	)
}

/** The template and the section's heading, when the template has a per-customer section `key`. */
async function sectionName(templateId: number, key: string): Promise<Result<string, Error>> {
	const template = await getDocumentTemplate(templateId)
	if (Result.isError(template)) {
		return template
	}
	const section = template.value.sections.find((s) => s.key === key)
	if (section?.text !== 'tenant') {
		return Result.err(new ValidationError(`Section ${key} has no customer text`))
	}
	return Result.ok(`${template.value.name} / ${section.heading}`)
}

async function storedText(
	tenantId: number,
	templateId: number,
	key: string,
): Promise<DocumentTextRow | undefined> {
	const [row] = await getDb()
		.select()
		.from(document_texts)
		.where(
			and(
				eq(document_texts.tenant_id, tenantId),
				eq(document_texts.template_id, templateId),
				eq(document_texts.section, key),
			),
		)
		.limit(1)
	return row
}

/**
 * Sets one section's Markdown, which also counts as a review. An empty (or
 * whitespace-only) body removes the section's text; returns the stored row,
 * or `null` after a removal. Refused with a `ConflictError` when the stored
 * body is no longer `base`, the one the edit started from.
 */
export async function setDocumentText(
	tenantId: number,
	templateId: number,
	key: string,
	{ body, base }: DocumentTextBody,
	userId: number,
): Promise<Result<DocumentTextRow | null, Error>> {
	const name = await sectionName(templateId, key)
	if (Result.isError(name)) {
		return name
	}
	if (!(await tenantExists(tenantId))) {
		return Result.err(new NotFoundError('Tenant not found'))
	}
	const before = await storedText(tenantId, templateId, key)
	if ((before?.body ?? '') !== base) {
		return Result.err(new ConflictError(TEXT_CHANGED))
	}
	// Each write repeats the check in SQL: another save may land in between.
	const unchanged = before
		? and(eq(document_texts.id, before.id), eq(document_texts.body, base))
		: undefined
	if (body.trim() === '') {
		if (!before) {
			return Result.ok(null)
		}
		const deleted = await tryWrite(() =>
			getDb().delete(document_texts).where(unchanged).returning({ id: document_texts.id }),
		)
		if (Result.isError(deleted)) {
			return deleted
		}
		if (deleted.value.length === 0) {
			return Result.err(new ConflictError(TEXT_CHANGED))
		}
		await logDelete('document_text', snapshotOf(before, name.value))
		return Result.ok(null)
	}
	const now = nowSeconds()
	const changed = { body, updated_at: now, updated_by: userId, reviewed_at: now }
	const written = await tryWrite(() =>
		before
			? getDb().update(document_texts).set(changed).where(unchanged).returning()
			: getDb()
					.insert(document_texts)
					.values({
						tenant_id: tenantId,
						template_id: templateId,
						section: key,
						...changed,
					})
					.onConflictDoNothing()
					.returning(),
	)
	if (Result.isError(written)) {
		return written
	}
	const row = written.value[0]
	if (!row) {
		return Result.err(new ConflictError(TEXT_CHANGED))
	}
	const after = snapshotOf(row, name.value)
	if (before) {
		await logUpdate('document_text', snapshotOf(before, name.value), Result.ok(after))
	} else {
		await logCreate('document_text', Result.ok(after))
	}
	return Result.ok(row)
}

/** Marks a stored text as reviewed without changing it. */
export async function reviewDocumentText(
	tenantId: number,
	templateId: number,
	key: string,
	userId: number,
): Promise<Result<DocumentTextRow, Error>> {
	const name = await sectionName(templateId, key)
	if (Result.isError(name)) {
		return name
	}
	const before = await storedText(tenantId, templateId, key)
	if (!before) {
		return Result.err(new NotFoundError('Document text not found'))
	}
	const written = await tryWrite(() =>
		getDb()
			.update(document_texts)
			.set({ reviewed_at: nowSeconds(), updated_by: userId })
			.where(eq(document_texts.id, before.id))
			.returning(),
	)
	if (Result.isError(written)) {
		return written
	}
	const row = written.value[0]
	if (!row) {
		return Result.err(new NotFoundError('Document text not found'))
	}
	await logUpdate(
		'document_text',
		snapshotOf(before, name.value),
		Result.ok(snapshotOf(row, name.value)),
	)
	return Result.ok(row)
}

/** One logged change of a customer's section text. */
export interface DocumentTextRevision {
	created_at: number
	username: string
	section: string
}

/**
 * Logged changes of a tenant's texts for a template, newest first. Reads
 * the change log, so it shows only what is still retained there.
 */
export async function documentTextRevisions(
	tenantId: number,
	templateId: number,
	limit: number,
): Promise<DocumentTextRevision[]> {
	const data = sql`coalesce(${object_changes.postchange_data}, ${object_changes.prechange_data})`
	return await getDb()
		.select({
			created_at: object_changes.created_at,
			username: object_changes.username,
			section: sql<string>`${data}->>'section'`,
		})
		.from(object_changes)
		.where(
			and(
				eq(object_changes.object_type, 'document_text'),
				eq(object_changes.tenant_id, tenantId),
				sql`(${data}->>'template_id')::int = ${templateId}`,
			),
		)
		.orderBy(desc(object_changes.created_at), desc(object_changes.id))
		.limit(limit)
}
