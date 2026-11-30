/**
 * Attachments API wrappers: image list, multipart upload / replace, edit
 * and delete over the hono RPC client. Errors surface as `Result.err` with
 * the server's `{ error }` message. Images load straight from
 * `attachment_file_url` (same-origin, the session cookie authorizes them).
 */
import type { Result } from 'better-result'
import type { AttachmentJson, AttachmentUpdate } from 'shared/src/types'
import { t } from '../i18n'
import { by_id, client, failed, to_query, to_result } from './client'

export type { AttachmentJson }

/** Owner of an attachment: exactly one of the three ids. */
export type AttachmentOwner = { site_id: number } | { location_id: number } | { rack_id: number }

export async function fetch_attachments(
	owner: AttachmentOwner,
): Promise<Result<AttachmentJson[], Error>> {
	const res = await client.attachments.$get({
		query: to_query({
			site: 'site_id' in owner ? owner.site_id : undefined,
			location: 'location_id' in owner ? owner.location_id : undefined,
			rack: 'rack_id' in owner ? owner.rack_id : undefined,
		}),
	})
	return to_result<AttachmentJson[]>(res, failed.list('noun.attachment'))
}

export async function fetch_attachment(id: number): Promise<Result<AttachmentJson, Error>> {
	const res = await client.attachments[':id'].$get(by_id(id))
	return to_result<AttachmentJson>(res, failed.load('noun.attachment'))
}

export async function upload_attachment(
	owner: AttachmentOwner,
	file: File,
	description?: string,
): Promise<Result<AttachmentJson, Error>> {
	const res = await client.attachments.$post({
		form: {
			file,
			...('site_id' in owner
				? { site_id: String(owner.site_id) }
				: 'location_id' in owner
					? { location_id: String(owner.location_id) }
					: { rack_id: String(owner.rack_id) }),
			...(description ? { description } : {}),
		},
	})
	return to_result<AttachmentJson>(res, t('api.uploadFailed', { name: file.name }))
}

export async function update_attachment(
	id: number,
	patch: AttachmentUpdate,
): Promise<Result<AttachmentJson, Error>> {
	const res = await client.attachments[':id'].$patch({ ...by_id(id), json: patch })
	return to_result<AttachmentJson>(res, failed.update('noun.attachment'))
}

/** Replaces the image file; the description stays. */
export async function replace_attachment_file(
	id: number,
	file: File,
): Promise<Result<AttachmentJson, Error>> {
	const res = await client.attachments[':id'].file.$put({ ...by_id(id), form: { file } })
	return to_result<AttachmentJson>(res, t('api.uploadFailed', { name: file.name }))
}

/** A floor plan using the image as its reference keeps its drawing without it. */
export async function delete_attachment(id: number): Promise<Result<unknown, Error>> {
	const res = await client.attachments[':id'].$delete(by_id(id))
	return to_result<unknown>(res, failed.delete('noun.attachment'))
}

/** Image URL; the storage key changes with every file, so a replace busts the cache. */
export function attachment_file_url(attachment: AttachmentJson): string {
	return `/api/attachments/${attachment.id}/file?v=${encodeURIComponent(attachment.storage_key)}`
}
