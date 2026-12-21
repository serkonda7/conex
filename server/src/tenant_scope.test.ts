import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import path from 'node:path'
import { SQL } from 'bun'
import { type AppConfig, initConfig } from './config'
import { closeDb, getDb, initDb } from './db/connection'
import { fullAccessRoleId } from './db/roles'
import { createLocalUser } from './db/users'
import { createApp } from './index'
import {
	device_roles,
	device_types,
	manufacturers,
	rack_types,
	role_permissions,
	roles,
	tenants,
	user_tenants,
} from './schema'
import { get_signed_jwt } from './sessions'

/**
 * Tenant scope of the API: a user limited to tenant A must neither read nor
 * write rows of tenant B or shared (tenant-less) rows, nor point a write at
 * them (a device into B's rack, A's site into B's site group, …). The same
 * writes pointing at A's rows pass, so a 403 here is the scope gate, not a
 * malformed body.
 *
 * Runs against its own database `<CONEX_DATABASE_URL db>_scope_test`,
 * created fresh per run; skipped without `CONEX_DATABASE_URL`.
 */

const baseUrl = process.env.CONEX_DATABASE_URL?.trim()

type Json = Record<string, unknown>

let app: ReturnType<typeof createApp>
let scopedCookie = ''
let globalCookie = ''
let adminSql: SQL | null = null
let dbName = ''

/** Ids of the fixture rows, per tenant (`a`: the scoped user's, `b`: another). */
const ids = {
	tenant: { a: 0, b: 0 },
	site: { a: 0, b: 0 },
	location: { a: 0, b: 0 },
	desk: { a: 0, b: 0 },
	rack: { a: 0, b: 0, shared: 0 },
	shelf: { a: 0, b: 0 },
	siteGroup: { a: 0, b: 0 },
	device: { a: 0, b: 0 },
	host: { a: 0, b: 0 },
	employee: { a: 0 },
	rackType: 0,
	deviceType: 0,
	role: 0,
	hostRole: 0,
}

async function call(
	cookie: string,
	method: string,
	url: string,
	body?: Json,
): Promise<{ status: number; json: Json }> {
	const res = await app.request(url, {
		method,
		headers: {
			cookie: `auth_token=${cookie}`,
			...(body ? { 'content-type': 'application/json' } : {}),
		},
		body: body ? JSON.stringify(body) : undefined,
	})
	const text = await res.text()
	return { status: res.status, json: text ? (JSON.parse(text) as Json) : {} }
}

/** Creates a row as the global user; returns its id. */
async function create(url: string, body: Json): Promise<number> {
	const res = await call(globalCookie, 'POST', url, body)
	if (res.status !== 201) {
		throw new Error(`POST ${url} answered ${res.status}: ${JSON.stringify(res.json)}`)
	}
	return res.json.id as number
}

const scoped = (method: string, url: string, body?: Json): ReturnType<typeof call> =>
	call(scopedCookie, method, url, body)

async function setup(): Promise<void> {
	const base = new URL(baseUrl as string)
	dbName = `${base.pathname.replace(/^\//, '') || 'conex'}_scope_test`
	const adminUrl = new URL(base)
	adminUrl.pathname = '/postgres'
	adminSql = new SQL(adminUrl.toString())
	await adminSql.unsafe(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`)
	await adminSql.unsafe(`CREATE DATABASE "${dbName}"`)
	const url = new URL(base)
	url.pathname = `/${dbName}`

	initConfig({
		auth: {
			appKey: 'scope-test-app-key-0123456789abcdef-0123456789',
			jwtKeyVersion: 1,
			loginRateLimit: { maxAttempts: 10, windowSeconds: 300 },
			secureCookies: false,
		},
		documents: {},
		integrations: { mode: 'mock', mockDir: 'integrations-mock' },
		storage: { attachmentsDir: 'attachments' },
	} as AppConfig)
	const serverRoot = path.resolve(import.meta.dir, '..')
	await initDb({ url: url.toString(), serverRoot })
	app = createApp()

	const db = getDb()
	const [tenantA] = await db.insert(tenants).values({ name: 'Scope A' }).returning()
	const [tenantB] = await db.insert(tenants).values({ name: 'Scope B' }).returning()
	ids.tenant = { a: tenantA.id, b: tenantB.id }

	const [maker] = await db.insert(manufacturers).values({ name: 'Scope Maker' }).returning()
	const [rackType] = await db
		.insert(rack_types)
		.values({
			manufacturer_id: maker.id,
			model: 'Scope 42U',
			form_factor: '4-post cabinet',
			u_height: 42,
		})
		.returning()
	const [deviceType] = await db
		.insert(device_types)
		.values({ manufacturer_id: maker.id, model: 'Scope 1U', u_height: 1 })
		.returning()
	ids.rackType = rackType.id
	ids.deviceType = deviceType.id
	const [role] = await db.insert(device_roles).values({ name: 'Scope Role' }).returning()
	ids.role = role.id
	const [hostRole] = await db
		.insert(device_roles)
		.values({ name: 'Scope Host', can_host_vms: true })
		.returning()
	ids.hostRole = hostRole.id

	const globalUser = await createLocalUser(
		'scope-global',
		null as never,
		await fullAccessRoleId(),
	)
	globalCookie = await get_signed_jwt(globalUser)
	const [editor] = await db.insert(roles).values({ name: 'Scope Editor' }).returning()
	await db
		.insert(role_permissions)
		.values(
			['view', 'edit', 'delete'].map((permission) => ({ role_id: editor.id, permission })),
		)
	const scopedUser = await createLocalUser('scope-a', null as never, editor.id)
	await db.insert(user_tenants).values({ user_id: scopedUser.id, tenant_id: tenantA.id })
	scopedCookie = await get_signed_jwt(scopedUser)

	for (const key of ['a', 'b'] as const) {
		const tenant = ids.tenant[key]
		ids.siteGroup[key] = await create('/site-groups', {
			name: `Group ${key}`,
			tenant_id: tenant,
		})
		ids.site[key] = await create('/sites', { name: `Site ${key}`, tenant_id: tenant })
		ids.location[key] = await create('/locations', {
			name: `Room ${key}`,
			site_id: ids.site[key],
		})
		ids.desk[key] = await create('/locations', {
			name: `Desk ${key}`,
			type: 'desk',
			site_id: ids.site[key],
			parent_id: ids.location[key],
		})
		ids.rack[key] = await create('/racks', {
			name: `Rack ${key}`,
			site_id: ids.site[key],
			tenant_id: tenant,
			rack_type_id: ids.rackType,
		})
		ids.shelf[key] = await create('/shelves', {
			rack_id: ids.rack[key],
			position_u: 40,
		})
		ids.device[key] = await create('/devices', {
			name: `Device ${key}`,
			device_type_id: ids.deviceType,
			device_role_id: ids.role,
			tenant_id: tenant,
			site_id: ids.site[key],
		})
		ids.host[key] = await create('/devices', {
			name: `Host ${key}`,
			device_type_id: ids.deviceType,
			device_role_id: ids.hostRole,
			tenant_id: tenant,
			site_id: ids.site[key],
		})
	}
	ids.rack.shared = await create('/racks', {
		name: 'Shared rack',
		site_id: ids.site.a,
		tenant_id: null,
		rack_type_id: ids.rackType,
	})
	ids.employee.a = await create('/employees', {
		last_name: 'Employee A',
		tenant_id: ids.tenant.a,
	})
}

async function teardown(): Promise<void> {
	await closeDb()
	if (adminSql) {
		await adminSql.unsafe(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`)
		await adminSql.close()
	}
}

/** A device body placed by `placement`, in tenant A. */
const deviceBody = (name: string, placement: Json): Json => ({
	name,
	device_type_id: ids.deviceType,
	device_role_id: ids.role,
	tenant_id: ids.tenant.a,
	...placement,
})

describe.skipIf(!baseUrl)('tenant scope of the API', () => {
	beforeAll(setup, 60_000)
	afterAll(teardown)

	test('reads of another tenant are refused', async () => {
		for (const url of [
			`/devices/${ids.device.b}`,
			`/sites/${ids.site.b}`,
			`/locations/${ids.location.b}`,
			`/racks/${ids.rack.b}`,
			`/racks/${ids.rack.shared}`,
			`/site-groups/${ids.siteGroup.b}`,
			`/shelves/${ids.shelf.b}`,
		]) {
			expect({ url, status: (await scoped('GET', url)).status }).toEqual({ url, status: 403 })
		}
		expect((await scoped('GET', `/devices/${ids.device.a}`)).status).toBe(200)
		expect((await scoped('GET', `/sites?tenant=${ids.tenant.b}`)).status).toBe(403)
	})

	test('lists hold only the own tenant', async () => {
		for (const id of [ids.device.a, ids.device.b]) {
			const saved = await call(globalCookie, 'PUT', `/devices/${id}/modules/software`, {
				applications: [{ name: 'Scope Editor', version: '4.2' }, { name: 'Viewer' }],
			})
			expect(saved.status).toBe(200)
		}
		for (const url of [
			'/devices?search=editor%204.2&module=software',
			'/devices',
			'/sites',
			'/locations',
			'/racks',
			'/site-groups',
			'/employees',
		]) {
			const res = await scoped('GET', url)
			expect(res.status).toBe(200)
			const rows = res.json.items as { tenant_id?: number | null; tenant_ids?: number[] }[]
			expect(rows.length).toBeGreaterThan(0)
			for (const row of rows) {
				const tenantsOf = row.tenant_ids ?? [row.tenant_id]
				expect({ url, tenants: tenantsOf }).toEqual({ url, tenants: [ids.tenant.a] })
			}
		}
	})

	test('rows of another tenant cannot be changed or deleted', async () => {
		expect((await scoped('PATCH', `/devices/${ids.device.b}`, { name: 'x' })).status).toBe(403)
		expect((await scoped('PATCH', `/sites/${ids.site.b}`, { name: 'x' })).status).toBe(403)
		expect((await scoped('PATCH', `/racks/${ids.rack.b}`, { name: 'x' })).status).toBe(403)
		expect((await scoped('DELETE', `/locations/${ids.location.b}`)).status).toBe(403)
		expect(
			(await scoped('PATCH', `/devices/${ids.device.a}`, { tenant_id: ids.tenant.b })).status,
		).toBe(403)
		expect(
			(await scoped('POST', '/devices', deviceBody('x', { tenant_id: ids.tenant.b }))).status,
		).toBe(403)
	})

	test('devices only go into rows of the own tenant', async () => {
		const foreign: [string, Json][] = [
			['site', { site_id: ids.site.b }],
			['location', { location_id: ids.location.b }],
			['rack', { rack_id: ids.rack.b }],
			['shared rack', { rack_id: ids.rack.shared }],
			['shelf', { shelf_id: ids.shelf.b }],
		]
		for (const [what, placement] of foreign) {
			const created = await scoped(
				'POST',
				'/devices',
				deviceBody(`New in ${what}`, placement),
			)
			expect({ what, status: created.status }).toEqual({ what, status: 403 })
			const moved = await scoped('PATCH', `/devices/${ids.device.a}`, placement)
			expect({ what, status: moved.status }).toEqual({ what, status: 403 })
		}
		expect(
			(await scoped('POST', `/devices/${ids.device.a}/move`, { rack_id: ids.rack.b })).status,
		).toBe(403)
		expect(
			(await scoped('POST', '/devices', deviceBody('Own rack', { rack_id: ids.rack.a })))
				.status,
		).toBe(201)
		expect(
			(await scoped('PATCH', `/devices/${ids.device.a}`, { location_id: ids.location.a }))
				.status,
		).toBe(200)
		const assigned = await scoped(
			'POST',
			'/devices',
			deviceBody('Assigned', { employee_ids: [ids.employee.a] }),
		)
		expect(assigned.status).toBe(201)
		const available = await scoped(
			'GET',
			`/devices?available=true&role=${ids.hostRole}&mountable=true`,
		)
		expect(available.status).toBe(200)
		const replacements = await scoped(
			'GET',
			`/devices?available=true&role=${ids.role}&mountable=true`,
		)
		expect(replacements.status).toBe(200)
		expect(replacements.json.items).toEqual([])
		expect((available.json.items as { id: number }[]).map((row) => row.id)).toEqual([
			ids.host.a,
		])
	})

	test('racks, shelves and locations only go into rows of the own tenant', async () => {
		const rack = (placement: Json): Json => ({
			name: 'New rack',
			tenant_id: ids.tenant.a,
			rack_type_id: ids.rackType,
			...placement,
		})
		expect((await scoped('POST', '/racks', rack({ site_id: ids.site.b }))).status).toBe(403)
		expect(
			(
				await scoped(
					'POST',
					'/racks',
					rack({ site_id: ids.site.a, location_id: ids.location.b }),
				)
			).status,
		).toBe(403)
		expect(
			(await scoped('PATCH', `/racks/${ids.rack.a}`, { location_id: ids.location.b })).status,
		).toBe(403)
		expect((await scoped('POST', '/racks', rack({ site_id: ids.site.a }))).status).toBe(201)

		expect(
			(await scoped('POST', '/shelves', { rack_id: ids.rack.b, position_u: 30 })).status,
		).toBe(403)
		expect(
			(await scoped('PATCH', `/shelves/${ids.shelf.a}`, { rack_id: ids.rack.b })).status,
		).toBe(403)
		expect(
			(await scoped('POST', '/locations', { name: 'x', site_id: ids.site.b })).status,
		).toBe(403)
	})

	test('sites only join site groups of the own tenant', async () => {
		expect(
			(
				await scoped('POST', '/sites', {
					name: 'x',
					tenant_id: ids.tenant.a,
					site_group_id: ids.siteGroup.b,
				})
			).status,
		).toBe(403)
		expect(
			(await scoped('PATCH', `/sites/${ids.site.a}`, { site_group_id: ids.siteGroup.b }))
				.status,
		).toBe(403)
		expect(
			(await scoped('PATCH', `/sites/${ids.site.a}`, { site_group_id: ids.siteGroup.a }))
				.status,
		).toBe(200)
	})

	test('employees only get desks of the own tenant', async () => {
		expect(
			(
				await scoped('POST', '/employees', {
					last_name: 'x',
					tenant_id: ids.tenant.a,
					desk_ids: [ids.desk.b],
				})
			).status,
		).toBe(403)
		expect(
			(await scoped('PATCH', `/employees/${ids.employee.a}`, { desk_ids: [ids.desk.b] }))
				.status,
		).toBe(403)
		expect(
			(await scoped('PATCH', `/employees/${ids.employee.a}`, { desk_ids: [ids.desk.a] }))
				.status,
		).toBe(200)
	})

	test('VMs, floor plans and cables stay in the own tenant', async () => {
		expect(
			(
				await scoped('POST', '/virtual-machines', {
					name: 'vm',
					device_role_id: ids.role,
					host_device_id: ids.host.b,
				})
			).status,
		).toBe(403)
		expect((await scoped('POST', '/floorplan-drawings', { site_id: ids.site.b })).status).toBe(
			403,
		)
		const ifaceOf = async (device: number): Promise<number> => {
			const iface = await call(globalCookie, 'POST', `/devices/${device}/interfaces`, {
				name: 'eth0',
				kind: 'rj45',
			})
			if (iface.status !== 201) {
				throw new Error(`interface: ${iface.status} ${JSON.stringify(iface.json)}`)
			}
			return iface.json.id as number
		}
		const a = await ifaceOf(ids.device.a)
		const b = await ifaceOf(ids.device.b)
		expect(
			(await scoped('POST', '/cables', { a_interface_id: a, b_interface_id: b })).status,
		).toBe(403)
	})

	test('a device migrates only to a device of its tenant', async () => {
		const body = (target: number): Json => ({
			target_id: target,
			ports: [],
			placement: false,
			assignment: false,
			vms: false,
			name: false,
		})
		expect(
			(await scoped('POST', `/devices/${ids.device.a}/migrate`, body(ids.device.b))).status,
		).toBe(403)
		expect(
			(
				await call(
					globalCookie,
					'POST',
					`/devices/${ids.device.a}/migrate`,
					body(ids.device.b),
				)
			).status,
		).toBe(409)
		expect(
			(await scoped('POST', `/devices/${ids.device.a}/migrate`, body(ids.host.a))).status,
		).toBe(200)
	})

	test('the global user may use shared rows', async () => {
		const res = await call(
			globalCookie,
			'POST',
			'/devices',
			deviceBody('In shared rack', { rack_id: ids.rack.shared }),
		)
		expect(res.status).toBe(201)
	})
})
