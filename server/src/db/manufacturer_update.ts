import { Result } from 'better-result'
import { eq } from 'drizzle-orm'
import { MANUFACTURER_AI_FIELDS, type ManufacturerAiApply } from 'shared/src/schemas'
import { manufacturers } from '../schema'
import { getDb, withTransaction } from './connection'
import { ConflictError } from './errors'
import { errOf } from './list'
import { getManufacturer, type ManufacturerRow, updateManufacturer } from './templates'

/**
 * What an AI proposal rests on: the name it was researched for and the fields
 * it may change. Manufacturers store no change time, so their values are hashed.
 */
export function manufacturerRevision(row: ManufacturerRow): string {
	const basis = [row.name, ...MANUFACTURER_AI_FIELDS.map((field) => row[field])]
	return Bun.hash(JSON.stringify(basis)).toString()
}

/** Writes the reviewed fields; refuses when the manufacturer changed since `revision`. */
export async function applyManufacturerAiUpdate(
	id: number,
	input: ManufacturerAiApply,
): Promise<Result<ManufacturerRow, Error>> {
	try {
		return await withTransaction(async () => {
			// Locked, so no other write slips in between the check and the update.
			await getDb()
				.select({ id: manufacturers.id })
				.from(manufacturers)
				.where(eq(manufacturers.id, id))
				.for('update')
			const current = await getManufacturer(id)
			if (Result.isError(current)) {
				return current
			}
			if (manufacturerRevision(current.value) !== input.revision) {
				return Result.err(
					new ConflictError(
						'The manufacturer changed since this proposal; generate it again',
					),
				)
			}
			return updateManufacturer(id, input.fields)
		})
	} catch (err) {
		return Result.err(errOf(err))
	}
}
