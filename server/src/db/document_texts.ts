/**
 * Text chapters of a tenant's printed documents (`document_texts`): one
 * Markdown body per kind and section, written by hand on the tenant page.
 * Builders read them with `listDocumentTexts`. A write is logged as a
 * `document_text` change of the tenant.
 */
import { Result } from 'better-result'
import { and, eq } from 'drizzle-orm'
import { DOCUMENT_TEXT_SECTIONS, type DocumentTextKind } from 'shared/src/documents'
import { document_texts, tenants } from '../schema'
import { nowSeconds } from '../util/time'
import { logCreate, logDelete, logUpdate } from './changelog'
import { getDb } from './connection'
import { NotFoundError, ValidationError } from './errors'
import { tryWrite } from './list'

/** One stored section text. */
export type DocumentTextRow = typeof document_texts.$inferSelect

/**
 * Change-log snapshot: the section named `kind/section`, with the length of
 * its text instead of the text, so long texts don't fill the log.
 */
type DocumentTextSnapshot = Omit<DocumentTextRow, 'body'> & { name: string; characters: number }

function snapshotOf(row: DocumentTextRow, name: string): DocumentTextSnapshot {
	const { body, ...rest } = row
	return { ...rest, name, characters: body.length }
}

/** The text sections of a tenant for `kind`, in no particular order. */
export async function listDocumentTexts(
	tenantId: number,
	kind: DocumentTextKind,
): Promise<Result<DocumentTextRow[], Error>> {
	const tenant = await getDb()
		.select({ id: tenants.id })
		.from(tenants)
		.where(eq(tenants.id, tenantId))
		.limit(1)
	if (tenant.length === 0) {
		return Result.err(new NotFoundError('Tenant not found'))
	}
	return Result.ok(
		await getDb()
			.select()
			.from(document_texts)
			.where(and(eq(document_texts.tenant_id, tenantId), eq(document_texts.kind, kind))),
	)
}

/**
 * Sets one section's Markdown. An empty (or whitespace-only) body removes
 * the section's text; returns the stored row, or `null` after a removal.
 */
export async function setDocumentText(
	tenantId: number,
	kind: DocumentTextKind,
	section: string,
	body: string,
	userId: number,
): Promise<Result<DocumentTextRow | null, Error>> {
	if (!(DOCUMENT_TEXT_SECTIONS[kind] as readonly string[]).includes(section)) {
		return Result.err(new ValidationError(`Unknown section ${section} for ${kind}`))
	}
	const tenant = await getDb()
		.select({ id: tenants.id })
		.from(tenants)
		.where(eq(tenants.id, tenantId))
		.limit(1)
	if (tenant.length === 0) {
		return Result.err(new NotFoundError('Tenant not found'))
	}
	const [before] = await getDb()
		.select()
		.from(document_texts)
		.where(
			and(
				eq(document_texts.tenant_id, tenantId),
				eq(document_texts.kind, kind),
				eq(document_texts.section, section),
			),
		)
		.limit(1)
	const name = `${kind}/${section}`
	if (body.trim() === '') {
		if (!before) {
			return Result.ok(null)
		}
		const deleted = await tryWrite(() =>
			getDb().delete(document_texts).where(eq(document_texts.id, before.id)),
		)
		if (Result.isError(deleted)) {
			return deleted
		}
		await logDelete('document_text', snapshotOf(before, name))
		return Result.ok(null)
	}
	const changed = {
		body,
		updated_at: nowSeconds(),
		updated_by: userId,
	}
	const written = await tryWrite(() =>
		getDb()
			.insert(document_texts)
			.values({ tenant_id: tenantId, kind, section, ...changed })
			.onConflictDoUpdate({
				target: [document_texts.tenant_id, document_texts.kind, document_texts.section],
				set: changed,
			})
			.returning(),
	)
	if (Result.isError(written)) {
		return written
	}
	const row = written.value[0]
	if (!row) {
		return Result.err(new NotFoundError('Document text could not be saved'))
	}
	const after = snapshotOf(row, name)
	if (before) {
		await logUpdate('document_text', snapshotOf(before, name), Result.ok(after))
	} else {
		await logCreate('document_text', Result.ok(after))
	}
	return Result.ok(row)
}
