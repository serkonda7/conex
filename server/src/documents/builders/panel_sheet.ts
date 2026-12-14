/** One-page overview of a patch panel: where it sits and every port with its circuit. */
import { Result } from 'better-result'
import type { DocumentModel, DocumentOptions } from 'shared/src/documents'
import { getDevice } from '../../db/devices'
import { ValidationError } from '../../db/errors'
import { inScope } from '../../db/list'
import { getRack, listRackDevices } from '../../db/racks'
import type { BuildContext } from '../registry'
import { panelPorts } from './panel_ports'
import { NONE, position, surroundings } from './rack_sheet'

export async function buildPanelSheet(
	id: number,
	options: DocumentOptions,
	{ scope }: BuildContext,
): Promise<Result<DocumentModel, Error>> {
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
		kind: 'panel_sheet',
		title: { key: 'document.panelSheet' },
		subject: device.name,
		generated_at: Date.now(),
		language: options.lang,
		orientation: 'landscape',
		header: { tenant_name: names.tenant, site_name: names.site, tenant_id: names.tenantId },
		blocks: [
			{
				type: 'key_values',
				items: [
					{ label: { key: 'entity.tenant.one' }, value: names.tenant ?? NONE },
					{ label: { key: 'entity.site.one' }, value: names.site ?? NONE },
					{ label: { key: 'entity.location.one' }, value: names.location ?? NONE },
					{
						label: { key: 'entity.rack.one' },
						value: rackRow && inScope(rackRow.tenant_id, scope) ? rackRow.name : NONE,
					},
					{
						label: { key: 'document.position' },
						value: mounted ? position(mounted) : NONE,
					},
				],
			},
			{ type: 'panel_ports', ports: ports.value.map((port) => port.cell) },
		],
	})
}
