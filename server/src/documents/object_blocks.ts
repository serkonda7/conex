/**
 * The data blocks about one rack, room or patch panel. On landscape pages a
 * section's drawings stand beside its tables when they fit on one page.
 */
import { Result } from 'better-result'
import {
	type Block,
	type DocumentDataBlock,
	type DocumentObjectKind,
	isObjectBlock,
	type ObjectDataBlock,
	type TemplateDocOptions,
} from 'shared/src/documents'
import { NotFoundError } from '../db/errors'
import { inScope } from '../db/list'
import { deviceTenant, locationTenant, rackTenant } from '../db/owners'
import { loadPanel } from './panel_blocks'
import { loadRack, type Surroundings } from './rack_blocks'
import { loadRoom } from './room_blocks'

export interface ObjectRequest {
	/** The object blocks of the document. */
	used: ReadonlySet<ObjectDataBlock>
	/** Drawings go beside the tables if they fit. */
	beside: boolean
	elevations: TemplateDocOptions['elevations']
	scope: readonly number[] | undefined
}

export interface ObjectData {
	name: string
	siteId: number | null
	names: Surroundings
	/** Drawings go beside the tables: requested, and they fit on one page. */
	beside: boolean
	/** Relative widths of the columns (`COLUMN`). */
	widths: number[]
	blocks: Map<ObjectDataBlock, Block[]>
}

/** Column of each block when drawings and tables stand side by side. */
const COLUMN: Record<ObjectDataBlock, number> = {
	rack_elevation: 0,
	rack_info: 1,
	rack_devices: 1,
	room_info: 0,
	room_plan: 0,
	room_racks: 1,
	room_outlets: 2,
	room_devices: 2,
	room_desks: 2,
	panel_info: 0,
	panel_ports: 0,
}

/** Whether a section's blocks belong into more than one column. */
export function spansColumns(blocks: readonly DocumentDataBlock[]): boolean {
	return new Set(blocks.filter(isObjectBlock).map((block) => COLUMN[block])).size > 1
}

/** The object blocks of a section side by side, without empty columns. */
export function besideBlocks(blocks: readonly DocumentDataBlock[], object: ObjectData): Block[] {
	const columns = object.widths
		.map((width, column) => ({
			width,
			blocks: blocks
				.filter(isObjectBlock)
				.filter((block) => COLUMN[block] === column)
				.flatMap((block) => object.blocks.get(block) ?? []),
		}))
		.filter((column) => column.blocks.length > 0)
	return columns.length > 1
		? [
				{
					type: 'columns',
					widths: columns.map((column) => column.width),
					columns: columns.map((column) => column.blocks),
				},
			]
		: columns.flatMap((column) => column.blocks)
}

const OBJECTS: Record<
	DocumentObjectKind,
	{
		tenant: (id: number) => Promise<number | null | undefined>
		load: (id: number, request: ObjectRequest) => Promise<Result<ObjectData, Error>>
	}
> = {
	rack: { tenant: rackTenant, load: loadRack },
	room: { tenant: locationTenant, load: loadRoom },
	panel: { tenant: deviceTenant, load: loadPanel },
}

/** The object's data; an error when it is not one of the tenant or out of scope. */
export async function loadObjectData(
	kind: DocumentObjectKind,
	id: number,
	tenantId: number,
	request: ObjectRequest,
): Promise<Result<ObjectData, Error>> {
	const { tenant, load } = OBJECTS[kind]
	const owner = await tenant(id)
	if (owner === undefined || !inScope(owner, request.scope)) {
		return Result.err(new NotFoundError('Object not found'))
	}
	const loaded = await load(id, request)
	// An object without a tenant of its own belongs to that of its site.
	return Result.isOk(loaded) && loaded.value.names.tenantId !== tenantId
		? Result.err(new NotFoundError('Object not found'))
		: loaded
}
