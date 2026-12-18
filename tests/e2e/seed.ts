import fs from 'node:fs'
import path from 'node:path'
import { SQL } from 'bun'
import { closeDb, getDb, getSqlClient, initDb } from '../../server/src/db/connection'
import { fullAccessRoleId } from '../../server/src/db/roles'
import { createLocalUser, getUserByUsername, setTourVersion } from '../../server/src/db/users'
import {
	device_roles,
	device_types,
	devices,
	employee_tenants,
	employees,
	locations,
	manufacturers,
	rack_types,
	racks,
	shelves,
	sites,
	tenants,
} from '../../server/src/schema'

const dataDir: string = process.env.CONEX_E2E_DATA_DIR ?? path.resolve('test-results/e2e-data')
const username: string = process.env.CONEX_E2E_USERNAME ?? 'e2e-user'
const password: string = process.env.CONEX_E2E_PASSWORD ?? 'e2e-secret-123'
const repoRoot: string = path.resolve(import.meta.dir, '../..')

fs.mkdirSync(dataDir, { recursive: true })
const configPath = path.join(dataDir, 'config.toml')
if (!fs.existsSync(configPath)) {
	fs.writeFileSync(
		configPath,
		'[auth]\nappKey = "e2e-app-key-0123456789abcdef-0123456789abcdef"\nsecureCookies = false\n',
	)
}
// Keep e2e attachments next to the e2e config: the startup sweep removes
// files without a row, so sharing the dev directory would delete dev images.
if (!fs.readFileSync(configPath, 'utf8').includes('[storage]')) {
	fs.appendFileSync(
		configPath,
		`\n[storage]\nattachmentsDir = ${JSON.stringify(path.join(dataDir, 'attachments'))}\n`,
	)
}

// Create the dedicated e2e database on first run (via the maintenance db).
const dbUrl = new URL(process.env.CONEX_DATABASE_URL ?? '')
const dbName = decodeURIComponent(dbUrl.pathname.replace(/^\//, ''))
const adminUrl = new URL(dbUrl)
adminUrl.pathname = '/postgres'
const admin = new SQL(adminUrl.toString())
// CONEX_E2E_RESET_DB starts from an empty database so leftovers from earlier
// runs can't leak in. Attachment files go too: their rows are gone.
if ((process.env.CONEX_E2E_RESET_DB ?? '') !== '') {
	if (!dbName.endsWith('_e2e')) {
		throw new Error(`Refusing to reset "${dbName}": database name must end in _e2e.`)
	}
	await admin.unsafe(`DROP DATABASE IF EXISTS "${dbName.replaceAll('"', '""')}" WITH (FORCE)`)
	fs.rmSync(path.join(dataDir, 'attachments'), { recursive: true, force: true })
}
if ((await admin`SELECT 1 FROM pg_database WHERE datname = ${dbName}`).length === 0) {
	await admin.unsafe(`CREATE DATABASE "${dbName.replaceAll('"', '""')}"`)
}
await admin.close()

await initDb({
	migrationsFolder: path.join(repoRoot, 'server/drizzle'),
	serverRoot: path.join(repoRoot, 'server'),
})

const db = getDb()
let tenant = (await db.select().from(tenants)).find((row) => row.name === 'E2E Tenant')
if (!tenant) {
	tenant = (await db.insert(tenants).values({ name: 'E2E Tenant' }).returning())[0]
}

const site = (await db.select().from(sites)).find((row) => row.name === 'E2E Site')
if (!site) {
	await db.insert(sites).values({ name: 'E2E Site', tenant_id: tenant.id })
}

let manufacturer = (await db.select().from(manufacturers)).find((row) => row.name === 'E2E Maker')
if (!manufacturer) {
	manufacturer = (await db.insert(manufacturers).values({ name: 'E2E Maker' }).returning())[0]
}
for (const [model, u_height] of [
	['E2E 42U Cabinet', 42],
	['E2E 10U Cabinet', 10],
] as const) {
	await db
		.insert(rack_types)
		.values({
			manufacturer_id: manufacturer.id,
			model,
			form_factor: '4-post cabinet',
			u_height,
		})
		.onConflictDoUpdate({
			target: [rack_types.manufacturer_id, rack_types.model],
			set: { u_height, form_factor: '4-post cabinet', description: null, comments: null },
		})
}

const e2eSite = (await db.select().from(sites)).find((row) => row.name === 'E2E Site')
const e2eRackType = (await db.select().from(rack_types)).find(
	(row) => row.model === 'E2E 10U Cabinet',
)
const e2eServerType = (await db.select().from(device_types)).find(
	(row) => row.model === 'E2E 2U Server',
)
if (!e2eServerType) {
	await db
		.insert(device_types)
		.values({ manufacturer_id: manufacturer.id, model: 'E2E 2U Server', u_height: 2 })
} else {
	await getSqlClient()`UPDATE device_types SET u_height = 2 WHERE id = ${e2eServerType.id}`
}
const e2eServer = (await db.select().from(device_types)).find(
	(row) => row.model === 'E2E 2U Server',
)
const e2eSwitchType = (await db.select().from(device_types)).find(
	(row) => row.model === 'E2E 1U Switch',
)
if (!e2eSwitchType) {
	await db
		.insert(device_types)
		.values({ manufacturer_id: manufacturer.id, model: 'E2E 1U Switch', u_height: 1 })
} else {
	await getSqlClient()`UPDATE device_types SET u_height = 1 WHERE id = ${e2eSwitchType.id}`
}
const e2eSwitch = (await db.select().from(device_types)).find(
	(row) => row.model === 'E2E 1U Switch',
)
// Nested location tree for the locations list snapshot; parents come first.
if (e2eSite) {
	const locationTree = [
		{ name: 'E2E Floor 1', type: 'floor', parent: null },
		{ name: 'E2E Server Room', type: 'room', parent: 'E2E Floor 1' },
		{ name: 'E2E Cage A', type: 'other', parent: 'E2E Server Room' },
		{ name: 'E2E Storage Room', type: 'room', parent: 'E2E Floor 1' },
		{ name: 'E2E Floor 2', type: 'floor', parent: null },
	] as const
	const locationIds = new Map<string, number>()
	for (const location of locationTree) {
		const values = {
			site_id: e2eSite.id,
			parent_id: location.parent ? (locationIds.get(location.parent) ?? null) : null,
			tenant_id: tenant.id,
			name: location.name,
			type: location.type,
			description: null,
		}
		const existing = (await db.select().from(locations)).find(
			(row) => row.name === location.name,
		)
		if (existing) {
			await getSqlClient()`UPDATE locations SET ${getSqlClient()(values)} WHERE id = ${existing.id}`
			locationIds.set(location.name, existing.id)
		} else {
			const inserted = (await db.insert(locations).values(values).returning())[0]
			locationIds.set(location.name, inserted.id)
		}
	}
}

if (e2eSite && e2eRackType) {
	let e2eRole = (await db.select().from(device_roles)).find((row) => row.name === 'E2E Role')
	if (!e2eRole) {
		e2eRole = (
			await db
				.insert(device_roles)
				.values({ name: 'E2E Role', description: 'Role for screenshot coverage.' })
				.returning()
		)[0]
	}
	// Nested child for the device-roles list snapshot (indented tree rendering).
	let e2eChildRole = (await db.select().from(device_roles)).find(
		(row) => row.name === 'E2E Child Role',
	)
	if (!e2eChildRole) {
		e2eChildRole = (
			await db
				.insert(device_roles)
				.values({
					name: 'E2E Child Role',
					parent_id: e2eRole.id,
					description: 'Nested role for screenshot coverage.',
					icon: 'switch',
				})
				.returning()
		)[0]
	} else if (e2eChildRole.parent_id !== e2eRole.id) {
		await getSqlClient()`UPDATE device_roles SET parent_id = ${e2eRole.id} WHERE id = ${e2eChildRole.id}`
	}
	let visualRack = (await db.select().from(racks)).find((row) => row.name === 'E2E Visual Rack')
	if (!visualRack) {
		visualRack = (
			await db
				.insert(racks)
				.values({
					site_id: e2eSite.id,
					tenant_id: tenant.id,
					rack_type_id: e2eRackType.id,
					name: 'E2E Visual Rack',
					description: 'Rack for screenshot coverage.',
				})
				.returning()
		)[0]
	}
	if (e2eServer && e2eSwitch) {
		const visualDevices = [
			{
				name: 'E2E Edge Server',
				device_type_id: e2eServer.id,
				position_u: 9,
				face: 'front',
			},
			{
				name: 'E2E Rack Switch',
				device_type_id: e2eSwitch.id,
				position_u: 6,
				face: 'rear',
			},
			{
				name: 'E2E Spare Device',
				device_type_id: e2eSwitch.id,
				position_u: null,
				face: null,
			},
		]
		for (const device of visualDevices) {
			const values = {
				device_type_id: device.device_type_id,
				device_role_id: e2eRole.id,
				site_id: e2eSite.id,
				location_id: null,
				rack_id: visualRack.id,
				face: device.face,
				position_u: device.position_u,
				status: 'active',
				name: device.name,
				serial: null,
				device_id: null,
				tenant_id: tenant.id,
				description: null,
			}
			const existing = (await db.select().from(devices)).find(
				(row) => row.name === device.name,
			)
			if (existing) {
				await getSqlClient()`UPDATE devices SET ${getSqlClient()(values)} WHERE id = ${existing.id}`
			} else {
				await db.insert(devices).values(values)
			}
		}
		// Unracked device in a room of Floor 1: a floor plan candidate, offered
		// by the palette and the area target picker of the Floor 1 plan.
		const storageRoom = (await db.select().from(locations)).find(
			(row) => row.name === 'E2E Storage Room',
		)
		const looseValues = {
			device_type_id: e2eSwitch.id,
			device_role_id: e2eChildRole.id,
			site_id: e2eSite.id,
			location_id: storageRoom?.id ?? null,
			rack_id: null,
			face: null,
			position_u: null,
			status: 'active',
			name: 'E2E Floor Switch',
			serial: null,
			device_id: null,
			tenant_id: tenant.id,
			description: null,
		}
		const existingLoose = (await db.select().from(devices)).find(
			(row) => row.name === looseValues.name,
		)
		if (existingLoose) {
			await getSqlClient()`UPDATE devices SET ${getSqlClient()(looseValues)} WHERE id = ${existingLoose.id}`
		} else {
			await db.insert(devices).values(looseValues)
		}
	}
	const shelfValues = {
		rack_id: visualRack.id,
		name: 'E2E Visual Shelf',
		face: 'front',
		position_u: 2,
		mount_height: 1,
		mount_usable: false,
		reserved_height: 2,
		is_full_depth: false,
		description: 'Half-depth shelf for screenshot coverage.',
	}
	const existingShelf = (await db.select().from(shelves)).find(
		(row) => row.name === shelfValues.name,
	)
	if (existingShelf) {
		await getSqlClient()`UPDATE shelves SET ${getSqlClient()(shelfValues)} WHERE id = ${existingShelf.id}`
	} else {
		await db.insert(shelves).values(shelfValues)
	}
}

// Employee with several mail addresses and phone numbers for the visual suite.
const visualEmployee: Omit<typeof employees.$inferInsert, 'tenant_id'> = {
	salutation: 'ms',
	first_name: 'Erika',
	last_name: 'E2E Visual',
	title: 'Managing director',
	emails: [
		{ address: 'erika.visual@e2e.example', scope: 'work' },
		{ address: 'erika@private.example', scope: 'private' },
	],
	phones: [
		{ number: '+49 30 1234567', type: 'phone', scope: 'work' },
		{ number: '+49 170 1234567', type: 'mobile', scope: 'work' },
		{ number: '+49 30 7654321', type: 'phone', scope: 'private' },
	],
	active: true,
	description: 'Contact person for screenshot coverage.',
	comments: null,
}
const existingEmployee = (await db.select().from(employees)).find(
	(row) => row.last_name === visualEmployee.last_name,
)
// Recreated each run so earlier edits never leak into the baseline.
if (existingEmployee) {
	await getSqlClient()`DELETE FROM employees WHERE id = ${existingEmployee.id}`
}
const [insertedEmployee]: { id: number }[] = await db
	.insert(employees)
	.values({ ...visualEmployee, tenant_id: tenant.id })
	.returning({ id: employees.id })
if (!insertedEmployee) {
	throw new Error('Insert returned no employee')
}
await db
	.insert(employee_tenants)
	.values({ employee_id: insertedEmployee.id, tenant_id: tenant.id, position: 0 })

const e2eUser: { id: number } =
	(await getUserByUsername(username)) ??
	(await createLocalUser(username, await Bun.password.hash(password), await fullAccessRoleId()))
// The guided tour opens as a modal on first sign-in and would block every
// test: mark any tour version as seen.
const tourSeen: Awaited<ReturnType<typeof setTourVersion>> = await setTourVersion(
	e2eUser.id,
	1_000_000,
)
if (tourSeen.isErr()) {
	throw tourSeen.error
}

// Own user for the logout suite: one session per account, so logging out or in
// as `e2e-user` would sign out the session every other test shares.
const logoutUsername: string = 'e2e-logout'
const logoutUser: { id: number } =
	(await getUserByUsername(logoutUsername)) ??
	(await createLocalUser(
		logoutUsername,
		await Bun.password.hash(password),
		await fullAccessRoleId(),
	))
const logoutTourSeen: Awaited<ReturnType<typeof setTourVersion>> = await setTourVersion(
	logoutUser.id,
	1_000_000,
)
if (logoutTourSeen.isErr()) {
	throw logoutTourSeen.error
}

await closeDb()
