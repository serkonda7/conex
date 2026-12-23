/** The data blocks about one patch panel (`panel_*`): where it sits and every port with its circuit. */
import { Result } from 'better-result'
import type { Block, ObjectDataBlock } from 'shared/src/documents'
import { getDevice } from '../db/devices'
import { ValidationError } from '../db/errors'
import { inScope } from '../db/list'
import { getRack, listRackDevices } from '../db/racks'
import { panelPorts } from './builders/panel_ports'
import type { ObjectData, ObjectRequest } from './object_blocks'
import { NONE, position, surroundings } from './rack_blocks'

export async function loadPanel(
	id: number,
	{ scope }: ObjectRequest,
): Promise<Result<ObjectData, Error>> {
	const found = await getDevice(id)
	if (Result.isError(found)) {
		return found
	}
	const device = found.value
	const ports = await panelPorts(id, scope)
	if (Result.isError(ports)) {
		return ports
	}
	if (ports.value.length === 0) {
		return Result.err(new ValidationError('The device is not a patch panel'))
	}
	const rack = device.rack_id === null ? null : await getRack(device.rack_id)
	const rackRow = rack && Result.isOk(rack) ? rack.value : null
	const mounted =
		device.rack_id === null
			? undefined
			: (await listRackDevices(device.rack_id)).find((row) => row.id === id)
	const names = await surroundings(
		{
			site_id: device.site_id ?? 0,
			location_id: device.location_id ?? rackRow?.location_id ?? null,
			tenant_id: device.tenant_id,
		},
		scope,
	)
	return Result.ok({
		name: device.name,
		siteId: device.site_id,
		names,
		beside: false,
		widths: [1],
		blocks: new Map<ObjectDataBlock, Block[]>([
			[
				'panel_info',
				[
					{
						type: 'key_values',
						items: [
							{ label: { key: 'entity.tenant.one' }, value: names.tenant ?? NONE },
							{ label: { key: 'entity.site.one' }, value: names.site ?? NONE },
							{
								label: { key: 'entity.location.one' },
								value: names.location ?? NONE,
							},
							{
								label: { key: 'entity.rack.one' },
								value:
									rackRow && inScope(rackRow.tenant_id, scope)
										? rackRow.name
										: NONE,
							},
							{
								label: { key: 'document.position' },
								value: mounted ? position(mounted) : NONE,
							},
						],
					},
				],
			],
			['panel_ports', [{ type: 'panel_ports', ports: ports.value.map((port) => port.cell) }]],
		]),
	})
}
