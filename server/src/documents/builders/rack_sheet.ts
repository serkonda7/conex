/** One-page overview of a rack: elevation, devices, patch panels, room and site. */
import { Result } from 'better-result'
import type { Block, DocumentModel, DocumentOptions, DocumentText } from 'shared/src/documents'
import { inScope } from '../../db/list'
import { siteTenant } from '../../db/owners'
import {
	getElevation,
	getRack,
	getRackType,
	listRackDevices,
	type RackDeviceRow,
} from '../../db/racks'
import { getLocation, getSite, getTenant } from '../../db/tenancy'
import type { BuildContext } from '../registry'

/** Table rows that still fit beside the elevation on one landscape page. */
const MAX_ROWS_BESIDE_ELEVATION = 24

export const NONE = '—'

/** Ports named like a management interface are preferred for the management IP. */
const MANAGEMENT_PORT = /mgmt|manag|ilo|idrac|bmc/i

export function managementIp(device: {
	ports: Pick<RackDeviceRow['ports'][number], 'name' | 'ip_addresses'>[]
}): string {
	const addressed = device.ports.filter((port) => port.ip_addresses.length > 0)
	const chosen = addressed.find((entry) => MANAGEMENT_PORT.test(entry.name)) ?? addressed[0]
	return chosen ? chosen.ip_addresses.join(', ') : NONE
}

/** `HE12`, `HE12–13` or `HE12 (shelf)`. */
export function position(
	device: Pick<RackDeviceRow, 'position_u' | 'shelf_position_u' | 'u_height'>,
): DocumentText {
	if (device.position_u === null) {
		return { key: 'document.onShelf', params: { u: device.shelf_position_u ?? '' } }
	}
	const top = device.position_u + device.u_height - 1
	const u = device.u_height > 1 ? `${device.position_u}–${top}` : device.position_u
	return { key: 'common.unitPosition', params: { u } }
}

/** Names of the site, room and tenant; those outside the scope stay null. */
export async function surroundings(
	rack: { site_id: number; location_id: number | null; tenant_id: number | null },
	scope: readonly number[] | undefined,
): Promise<{
	tenantId: number | null
	tenant: string | null
	site: string | null
	location: string | null
}> {
	const siteOwner = (await siteTenant(rack.site_id)) ?? null
	const tenantId = rack.tenant_id ?? siteOwner
	const visible = inScope(siteOwner, scope)
	const [site, location, tenant] = await Promise.all([
		getSite(rack.site_id),
		rack.location_id === null ? null : getLocation(rack.location_id),
		tenantId !== null && inScope(tenantId, scope) ? getTenant(tenantId) : null,
	])
	return {
		tenantId,
		tenant: tenant && Result.isOk(tenant) ? tenant.value.name : null,
		site: visible && Result.isOk(site) ? site.value.name : null,
		location: visible && location && Result.isOk(location) ? location.value.name : null,
	}
}

/** The devices of a rack and, if any, its patch panels. */
export function deviceTables(
	devices: RackDeviceRow[],
	scope: readonly number[] | undefined,
	level: 2 | 3,
): Block[] {
	// Role and addresses of devices outside the requester's scope stay hidden.
	const visible = (device: RackDeviceRow): boolean => inScope(device.tenant_id, scope)
	const panels = devices.filter((device) => device.role_key === 'patch-panel')
	const listed = devices.filter((device) => device.role_key !== 'patch-panel')
	const tables: Block[] = [
		{
			type: 'section',
			heading: { key: 'document.devices' },
			level,
			blocks: [
				{
					type: 'table',
					columns: [
						{ label: { key: 'document.position' } },
						{ label: { key: 'common.name' } },
						{ label: { key: 'entity.deviceRole.one' } },
						{ label: { key: 'document.managementIp' } },
					],
					rows: listed.map((device) => [
						position(device),
						device.name,
						visible(device)
							? { role: device.role_name, role_key: device.role_key }
							: NONE,
						visible(device) ? managementIp(device) : NONE,
					]),
					empty: { key: 'document.noDevices' },
				},
			],
		},
	]
	if (panels.length > 0) {
		tables.push({
			type: 'section',
			heading: { key: 'document.patchPanels' },
			level,
			blocks: [
				{
					type: 'table',
					columns: [
						{ label: { key: 'document.position' } },
						{ label: { key: 'common.name' } },
						{ label: { key: 'common.type' } },
						{ label: { key: 'document.ports' }, align: 'right' },
					],
					rows: panels.map((panel) => [
						position(panel),
						panel.name,
						panel.device_type_model,
						visible(panel)
							? String(panel.ports.filter((port) => port.side === 'front').length)
							: NONE,
					]),
				},
			],
		})
	}
	return tables
}

export async function buildRackSheet(
	id: number,
	options: DocumentOptions,
	{ scope }: BuildContext,
): Promise<Result<DocumentModel, Error>> {
	const rack = await getRack(id)
	if (Result.isError(rack)) {
		return rack
	}
	const elevation = await getElevation(id)
	if (Result.isError(elevation)) {
		return elevation
	}
	const [devices, names, rackType] = await Promise.all([
		listRackDevices(id),
		surroundings(rack.value, scope),
		rack.value.rack_type_id === null ? null : getRackType(rack.value.rack_type_id),
	])

	const facts: Block = {
		type: 'key_values',
		items: [
			{ label: { key: 'entity.tenant.one' }, value: names.tenant ?? NONE },
			{ label: { key: 'entity.site.one' }, value: names.site ?? NONE },
			{ label: { key: 'entity.location.one' }, value: names.location ?? NONE },
			{
				label: { key: 'document.rackType' },
				value: rackType && Result.isOk(rackType) ? rackType.value.model : NONE,
			},
			{
				label: { key: 'document.height' },
				value: { key: 'common.unitPosition', params: { u: rack.value.height_u } },
			},
		],
	}
	const drawing: Block = {
		type: 'rack_elevation',
		name: rack.value.name,
		faces: ['front', 'rear'],
		elevation: elevation.value,
	}
	const tables = deviceTables(devices, scope, 2)

	const beside = devices.length <= MAX_ROWS_BESIDE_ELEVATION
	const content: Block[] = beside
		? [{ type: 'columns', columns: [[drawing], [facts, ...tables]] }]
		: [facts, drawing, ...tables]

	return Result.ok({
		kind: 'rack_sheet',
		title: { key: 'document.rackSheet' },
		subject: rack.value.name,
		generated_at: Date.now(),
		language: options.lang,
		orientation: beside ? 'landscape' : 'portrait',
		header: { tenant_name: names.tenant, site_name: names.site, tenant_id: names.tenantId },
		blocks: content,
	})
}
