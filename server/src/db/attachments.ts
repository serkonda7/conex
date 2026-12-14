/**
 * Attachments: PNG / JPEG images owned by one site, location or rack, or by a
 * tenant (its customer logo). The MSP logo has no owner. The row holds the
 * metadata, the file lives on disk (`storage.ts`). A new file is written (tmp,
 * then renamed) before its row; a failed insert removes it again. A delete
 * removes the row first and the file after the commit, so a crash leaves at
 * worst an orphan file, which the startup sweep removes.
 */
import { Result } from 'better-result'
import { asc, eq, getTableColumns, type SQL, sql } from 'drizzle-orm'
import type { AttachmentJson, AttachmentMime, AttachmentUpdate } from 'shared/src/schemas'
import { attachments, locations, racks, sites } from '../schema'
import {
	attachmentFileName,
	listAttachmentFiles,
	readAttachmentHead,
	removeAttachmentFiles,
	removeStoredFile,
	writeAttachmentFile,
} from '../storage'
import { IMAGE_EXTENSIONS, readImageInfo } from '../util/image'
import { nowSeconds } from '../util/time'
import { logCreate, logDelete, logDeletes, logUpdate } from './changelog'
import { getDb, withTransaction } from './connection'
import { NotFoundError } from './errors'
import { checkExists, findById, insertedId, isPatchEmpty, pickDefined, tryWrite } from './list'

export type AttachmentRow = typeof attachments.$inferSelect

/** Owner of an attachment: exactly one of the four ids is set. */
export interface AttachmentOwner {
	site_id?: number
	location_id?: number
	rack_id?: number
	tenant_id?: number
}

/** Uploaded file: the client's file name and the raw bytes. */
export interface AttachmentUpload {
	name: string
	bytes: Uint8Array
}

const NOT_FOUND = 'Attachment not found'

/** Stored files are `<uuid>.<ext>`, plus `<uuid>.tmp` while being written. */
const STORED_FILE = new RegExp(
	`^[0-9a-f-]{36}\\.(?:tmp|${Object.values(IMAGE_EXTENSIONS).join('|')})$`,
)

export function toJson(row: AttachmentRow): AttachmentJson {
	return row
}

function ownerCondition(owner: AttachmentOwner): SQL {
	if (owner.site_id !== undefined) {
		return eq(attachments.site_id, owner.site_id)
	}
	if (owner.location_id !== undefined) {
		return eq(attachments.location_id, owner.location_id)
	}
	if (owner.rack_id !== undefined) {
		return eq(attachments.rack_id, owner.rack_id)
	}
	if (owner.tenant_id !== undefined) {
		return eq(attachments.tenant_id, owner.tenant_id)
	}
	return sql`false`
}

/** A logo has no site, location or rack; the MSP logo has no tenant either. */
export function isLogoAttachment(
	row: Pick<AttachmentRow, 'site_id' | 'location_id' | 'rack_id'>,
): boolean {
	return row.site_id === null && row.location_id === null && row.rack_id === null
}

/** 404 when the owning site, location or rack does not exist. */
async function checkOwner(owner: AttachmentOwner): Promise<Result<undefined, Error>> {
	if (owner.site_id !== undefined) {
		return checkExists(sites, owner.site_id, 'Site not found')
	}
	if (owner.rack_id !== undefined) {
		return checkExists(racks, owner.rack_id, 'Rack not found')
	}
	return checkExists(locations, owner.location_id, 'Location not found')
}

/**
 * Display name of an upload: the base name without control characters,
 * capped in length. Falls back to `image.<ext>` when nothing is left.
 */
function cleanFilename(name: string, mime: AttachmentMime): string {
	const base = (name.split(/[/\\]/).pop() ?? '')
		.replace(/\p{Cc}/gu, '')
		.trim()
		.slice(0, 200)
	return base || `image.${IMAGE_EXTENSIONS[mime]}`
}

/** Checks the bytes and stores them under a fresh key; returns the row fields. */
async function storeUpload(
	upload: AttachmentUpload,
): Promise<
	Result<
		Pick<
			AttachmentRow,
			'filename' | 'mime' | 'size_bytes' | 'width_px' | 'height_px' | 'storage_key'
		>,
		Error
	>
> {
	const info = readImageInfo(upload.bytes)
	if (Result.isError(info)) {
		return info
	}
	const storageKey = crypto.randomUUID()
	const written = await writeAttachmentFile(storageKey, info.value.mime, upload.bytes)
	if (Result.isError(written)) {
		return written
	}
	return Result.ok({
		filename: cleanFilename(upload.name, info.value.mime),
		mime: info.value.mime,
		size_bytes: upload.bytes.length,
		width_px: info.value.width,
		height_px: info.value.height,
		storage_key: storageKey,
	})
}

/** Attachments of one owner, oldest first. */
export async function listAttachments(
	owner: AttachmentOwner,
): Promise<Result<AttachmentJson[], Error>> {
	const found = await checkOwner(owner)
	if (Result.isError(found)) {
		return found
	}
	const rows = await getDb()
		.select()
		.from(attachments)
		.where(ownerCondition(owner))
		.orderBy(asc(attachments.created_at), asc(attachments.id))
	return Result.ok(rows.map(toJson))
}

/** Raw row including the storage key (file serving, replace, delete). */
function getAttachmentRow(id: number): Promise<Result<AttachmentRow, Error>> {
	return findById(attachments, id, NOT_FOUND)
}

/**
 * Raw row plus the tenant that scopes it, in one statement for the access
 * gate: the owning site's, location's, rack's or tenant's. `null` when the
 * owner is shared (no tenant), `undefined` for the MSP logo, which any
 * signed-in user with `view` may read.
 */
export async function getAttachmentWithTenant(
	id: number,
): Promise<Result<{ row: AttachmentRow; tenant: number | null | undefined }, Error>> {
	const [found] = await getDb()
		.select({
			...getTableColumns(attachments),
			owner_tenant: sql<
				number | null
			>`coalesce(${attachments.tenant_id}, ${sites.tenant_id}, ${locations.tenant_id}, ${racks.tenant_id})`,
			unowned: sql<boolean>`num_nonnulls(${attachments.site_id}, ${attachments.location_id}, ${attachments.rack_id}, ${attachments.tenant_id}) = 0`,
		})
		.from(attachments)
		.leftJoin(sites, eq(sites.id, attachments.site_id))
		.leftJoin(locations, eq(locations.id, attachments.location_id))
		.leftJoin(racks, eq(racks.id, attachments.rack_id))
		.where(eq(attachments.id, id))
		.limit(1)
	if (!found) {
		return Result.err(new NotFoundError(NOT_FOUND))
	}
	const { owner_tenant, unowned, ...row } = found
	return Result.ok({ row, tenant: unowned ? undefined : owner_tenant })
}

export async function getAttachment(id: number): Promise<Result<AttachmentJson, Error>> {
	return (await getAttachmentRow(id)).map(toJson)
}

export interface SetLogoInput {
	/** Customer logo: the tenant that owns it. Omit for the MSP logo. */
	tenant_id?: number
	/**
	 * Reads and locks the owner's current logo id on the transaction; that
	 * attachment is removed once the new one is linked.
	 */
	current: () => Promise<number | null>
	/** The new image; `null` removes the logo. */
	upload: AttachmentUpload | null
	created_by: number | null
	/** Points the owner at the new attachment (`null`: no logo), on the same transaction. */
	link: (id: number | null) => Promise<void>
}

/**
 * Sets or removes a logo in one transaction: stores the new image, points the
 * owner at it through `link`, and deletes the previous logo attachment. Files
 * go after the commit; a failed transaction removes the new file again.
 * Returns the new attachment, `null` when the logo was removed.
 */
export async function setLogo(input: SetLogoInput): Promise<Result<AttachmentJson | null, Error>> {
	const stored = input.upload ? await storeUpload(input.upload) : null
	if (stored && Result.isError(stored)) {
		return stored
	}
	const written = await tryWrite(() =>
		withTransaction(
			async (): Promise<{ newId: number | null; old: AttachmentRow | undefined }> => {
				const newId = stored
					? insertedId(
							await getDb()
								.insert(attachments)
								.values({
									...stored.value,
									site_id: null,
									location_id: null,
									rack_id: null,
									tenant_id: input.tenant_id ?? null,
									description: null,
									created_at: nowSeconds(),
									created_by: input.created_by,
								})
								.returning({ id: attachments.id }),
						)
					: null
				const previous = await input.current()
				await input.link(newId)
				let old: AttachmentRow | undefined
				if (previous !== null) {
					const removed = await getDb()
						.delete(attachments)
						.where(eq(attachments.id, previous))
						.returning()
					old = removed[0]
				}
				return { newId, old }
			},
		),
	)
	if (Result.isError(written)) {
		if (stored && Result.isOk(stored)) {
			await removeAttachmentFiles([stored.value])
		}
		return written
	}
	const { newId, old } = written.value
	if (old) {
		await removeAttachmentFiles([old])
		await logDelete('attachment', toJson(old))
	}
	if (newId === null) {
		return Result.ok(null)
	}
	return await logCreate('attachment', await getAttachment(newId))
}

export async function createAttachment(
	owner: AttachmentOwner,
	upload: AttachmentUpload,
	input: { description?: string; created_by: number | null },
): Promise<Result<AttachmentJson, Error>> {
	const found = await checkOwner(owner)
	if (Result.isError(found)) {
		return found
	}
	const stored = await storeUpload(upload)
	if (Result.isError(stored)) {
		return stored
	}
	const id = await tryWrite(async () =>
		insertedId(
			await getDb()
				.insert(attachments)
				.values({
					...stored.value,
					site_id: owner.site_id ?? null,
					location_id: owner.location_id ?? null,
					rack_id: owner.rack_id ?? null,
					description: input.description || null,
					created_at: nowSeconds(),
					created_by: input.created_by,
				})
				.returning({ id: attachments.id }),
		),
	)
	if (Result.isError(id)) {
		await removeAttachmentFiles([stored.value])
		return id
	}
	return await logCreate('attachment', await getAttachment(id.value))
}

/**
 * Replaces the image of an attachment. A floor plan using it as its
 * reference image keeps the image's frame. The new file gets a new storage
 * key; the old file is removed once the row points at the new one.
 */
export async function replaceAttachmentFile(
	id: number,
	upload: AttachmentUpload,
): Promise<Result<AttachmentJson, Error>> {
	const current = await getAttachmentRow(id)
	if (Result.isError(current)) {
		return current
	}
	const stored = await storeUpload(upload)
	if (Result.isError(stored)) {
		return stored
	}
	const written = await tryWrite(() =>
		getDb().update(attachments).set(stored.value).where(eq(attachments.id, id)),
	)
	if (Result.isError(written)) {
		await removeAttachmentFiles([stored.value])
		return written
	}
	await removeAttachmentFiles([current.value])
	return await logUpdate('attachment', toJson(current.value), await getAttachment(id))
}

/** Updates the description. */
export async function updateAttachment(
	id: number,
	input: AttachmentUpdate,
): Promise<Result<AttachmentJson, Error>> {
	const current = await getAttachmentRow(id)
	if (Result.isError(current)) {
		return current
	}
	const patch: Partial<AttachmentRow> = pickDefined(input, ['description'])
	if (isPatchEmpty(patch)) {
		return Result.ok(toJson(current.value))
	}
	const [updated] = await getDb()
		.update(attachments)
		.set(patch)
		.where(eq(attachments.id, id))
		.returning()
	return updated
		? logUpdate('attachment', toJson(current.value), Result.ok(toJson(updated)))
		: Result.err(new NotFoundError(NOT_FOUND))
}

/**
 * Deletes an attachment. A floor plan using it as its reference image
 * keeps its drawing without the image.
 */
export async function deleteAttachment(id: number): Promise<Result<AttachmentJson, Error>> {
	const current = await getAttachmentRow(id)
	if (Result.isError(current)) {
		return current
	}
	const deleted = await tryWrite(() => getDb().delete(attachments).where(eq(attachments.id, id)))
	if (Result.isError(deleted)) {
		return deleted
	}
	await removeAttachmentFiles([current.value])
	return await logDelete('attachment', toJson(current.value))
}

/**
 * Deletes every attachment of an owner that is being deleted. Runs on the
 * caller's `getDb()` (its transaction) and returns the removed rows: the
 * caller removes their files with `removeAttachmentFiles` after the commit.
 */
export async function deleteOwnerAttachments(owner: AttachmentOwner): Promise<AttachmentRow[]> {
	const rows = await getDb().delete(attachments).where(ownerCondition(owner)).returning()
	await logDeletes('attachment', rows.map(toJson))
	return rows
}

/** JPEG headers (EXIF and frame segments) fit well within this many bytes. */
const JPEG_HEAD_BYTES = 256 * 1024

/**
 * Startup sweep: removes stored files (and leftover `.tmp` files) without a
 * row, and logs rows whose file is missing. Must run before the server
 * accepts uploads. Unrelated files in the directory are left alone.
 * Also corrects the stored size of JPEGs uploaded before the EXIF
 * orientation was applied (rotated phone photos showed stretched).
 */
export async function sweepAttachmentFiles(): Promise<
	Result<{ removed: number; missing: number; resized: number }, Error>
> {
	const files = await listAttachmentFiles()
	if (Result.isError(files)) {
		return files
	}
	const rows = await getDb()
		.select({
			id: attachments.id,
			storage_key: attachments.storage_key,
			mime: attachments.mime,
			width_px: attachments.width_px,
			height_px: attachments.height_px,
		})
		.from(attachments)
	const expected = new Set(rows.map((row) => attachmentFileName(row.storage_key, row.mime)))
	let removed = 0
	for (const name of files.value) {
		if (STORED_FILE.test(name) && !expected.has(name)) {
			const gone = await removeStoredFile(name)
			if (Result.isError(gone)) {
				return gone
			}
			removed++
		}
	}
	const present = new Set(files.value)
	const missing = rows.filter(
		(row) => !present.has(attachmentFileName(row.storage_key, row.mime)),
	)
	for (const row of missing) {
		console.warn(`Attachment #${row.id}: file ${row.storage_key} is missing`)
	}
	let resized = 0
	for (const row of rows) {
		if (
			row.mime !== 'image/jpeg' ||
			!present.has(attachmentFileName(row.storage_key, row.mime))
		) {
			continue
		}
		const head = await readAttachmentHead(row.storage_key, row.mime, JPEG_HEAD_BYTES)
		if (Result.isError(head)) {
			return head
		}
		const info = readImageInfo(head.value)
		if (
			Result.isOk(info) &&
			(info.value.width !== row.width_px || info.value.height !== row.height_px)
		) {
			await getDb()
				.update(attachments)
				.set({ width_px: info.value.width, height_px: info.value.height })
				.where(eq(attachments.id, row.id))
			resized++
		}
	}
	return Result.ok({ removed, missing: missing.length, resized })
}
