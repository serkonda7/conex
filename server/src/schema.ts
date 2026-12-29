import { type SQL, sql } from 'drizzle-orm'
import {
	type AnyPgColumn,
	bigint,
	boolean,
	check,
	cidr,
	customType,
	date,
	doublePrecision,
	type ExtraConfigColumn,
	foreignKey,
	type IndexBuilder,
	index,
	inet,
	integer,
	pgTable,
	primaryKey,
	text,
	unique,
	uniqueIndex,
} from 'drizzle-orm/pg-core'
import type { DocumentTemplateSection } from 'shared/src/documents'
import {
	type AcceptedMismatches,
	type AiChoiceJson,
	ATTACHMENT_MIMES,
	type BillingExceptionJson,
	type BillingLineMetricConfig,
	type BillingMetricConfig,
	type BundleRules,
	DEVICE_ROLE_ASSIGNMENTS,
	DEVICE_ROLE_ICONS,
	DEVICE_STATUSES,
	EMPLOYEE_SALUTATIONS,
	type EmployeeEmail,
	type EmployeePhone,
	HOLIDAY_REGIONS,
	IP_MODES,
	IP_RANGE_KINDS,
	LOCATION_TYPES,
	MODULE_KEYS,
	type ModuleData,
	type NotificationChangeJson,
	type NotificationSubjectJson,
	POE_MODES,
	POE_TYPES,
	PORT_SIDES,
	type SavedFilterJson,
	type SavedLayoutJson,
	type ServiceWindow,
	SUBNET_STATUSES,
	type TenantEmail,
	type TenantPhone,
	WIRELESS_BANDS,
	WIRELESS_ROLES,
	WIRELESS_SECURITIES,
} from 'shared/src/schemas'

/**
 * Trigram (GIN, `pg_trgm`) index on a text column, so the `%term%` ILIKE of
 * `searchCondition` can use an index instead of scanning the table. A search
 * ORs its columns, and Postgres only combines indexes (BitmapOr) when every
 * arm of the OR has one, so a table gets one on each column its searches OR
 * together. One index per column, not one multi-column index: either serves
 * the BitmapOr, and a single column stays usable and droppable on its own.
 * Only on tables that grow large; migration 0000 creates the extension.
 */
function trigramIndex(name: string, column: ExtraConfigColumn): IndexBuilder {
	return index(name).using('gin', column.op('gin_trgm_ops'))
}

/** CHECK of the IP mode rule: static has addresses, none or dhcp has none. */
function ipCheckSql(mode: AnyPgColumn, addresses: AnyPgColumn): SQL {
	return sql`(${mode} IS NOT DISTINCT FROM 'static') = (cardinality(${addresses}) > 0)`
}

/** Keep searches and integration lookups on the same partial index predicate.
 * The IP check guarantees that only static ports have addresses. */
export function hasPortAddress(port: { mac: AnyPgColumn; ip_mode: AnyPgColumn }): SQL {
	return sql`(${port.mac} is not null or ${port.ip_mode} = 'static')`
}

// P0 minimal schema: auth only. Domain tables (tenants, sites, racks,
// devices, cables) are added in P1-P5.
//
// Ids are Postgres identity integers (human readable in URLs and UIs).
// Flags (`connected`, ...) are Postgres booleans.
// Session ids and auth-state values stay opaque random strings: they are
// credentials, not entity references.
// Roles bundle permissions (`packages/shared/src/schemas.ts` `PERMISSIONS`); every
// user carries exactly one. Permission strings are service-enforced (no DB
// enum, writes go through `PermissionSchema`; unknown strings are ignored
// on load). Role delete is blocked while users reference it (service layer
// in `db/roles.ts`), so the users FK carries no cascade.
export const roles = pgTable('roles', {
	id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
	name: text('name').notNull().unique(),
	description: text('description'),
})

export const role_permissions = pgTable(
	'role_permissions',
	{
		role_id: integer('role_id')
			.notNull()
			.references(() => roles.id, { onDelete: 'cascade' }),
		permission: text('permission').notNull(),
	},
	(table) => [primaryKey({ columns: [table.role_id, table.permission] })],
)

export const users = pgTable('users', {
	id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
	username: text('username').notNull().unique(),
	password_hash: text('password_hash'),
	provider: text('provider').notNull().default('local'),
	provider_id: text('provider_id').unique(),
	// Assigned role (the first-run setup account gets a role holding every
	// permission).
	role_id: integer('role_id')
		.notNull()
		.references(() => roles.id),
	// The person behind the account (at most one account per employee).
	// Its tenant scope is exactly the employee's tenants (`employee_tenants`,
	// read live), so `user_tenants` stays empty. An inactive employee
	// cannot sign in. Never set for users whose role grants
	// `users.manage` (they are global). Employee delete is blocked while
	// an account exists (service layer in `db/employees.ts`).
	employee_id: integer('employee_id')
		.unique()
		.references(() => employees.id),
})

// Tenant scope of accounts without employee: none = global (all tenants),
// otherwise limited to these tenants. Always empty for `users.manage`
// holders and employee-linked accounts (service layer in `db/users.ts`).
// Tenant delete is blocked while referenced (`db/tenancy.ts`).
export const user_tenants = pgTable(
	'user_tenants',
	{
		user_id: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		tenant_id: integer('tenant_id')
			.notNull()
			.references(() => tenants.id),
	},
	(table) => [
		primaryKey({ columns: [table.user_id, table.tenant_id] }),
		index('user_tenants_tenant_id_idx').on(table.tenant_id),
	],
)

// API tokens for external systems (`db/api_tokens.ts`): only the SHA-256 of
// the secret is stored; every token expires (`expires_at`). `tenant_id` limits a token to one tenant (NULL = all);
// tenant delete is blocked while referenced (`db/tenancy.ts`).
export const api_tokens = pgTable(
	'api_tokens',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		name: text('name').notNull().unique(),
		token_hash: text('token_hash').notNull().unique(),
		prefix: text('prefix').notNull(),
		tenant_id: integer('tenant_id').references(() => tenants.id),
		created_at: bigint('created_at', { mode: 'number' }).notNull(),
		// Kept as text so the row stays readable after the user is deleted.
		created_by: text('created_by').notNull(),
		// Requests with the token fail from then on; it stays listed until deleted.
		expires_at: bigint('expires_at', { mode: 'number' }).notNull(),
		last_used_at: bigint('last_used_at', { mode: 'number' }),
	},
	(table) => [index('api_tokens_tenant_id_idx').on(table.tenant_id)],
)

export const sessions = pgTable(
	'sessions',
	{
		id: text('id').primaryKey(),
		user_id: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		created_at: bigint('created_at', { mode: 'number' }).notNull(),
		last_seen_at: bigint('last_seen_at', { mode: 'number' }).notNull(),
		expires_at: bigint('expires_at', { mode: 'number' }).notNull(),
		/**
		 * Set when a newer login of the same user ended this session; kept
		 * (until `sweepExpired`) so the request can say why it was rejected.
		 */
		replaced_at: bigint('replaced_at', { mode: 'number' }),
		/**
		 * "View as role": the session acts with this role's permissions instead
		 * of the user's own (see `authenticate`); null = own role. Per session,
		 * so signing out always ends it.
		 */
		view_as_role_id: integer('view_as_role_id').references(() => roles.id, {
			onDelete: 'set null',
		}),
	},
	(table) => [
		index('sessions_expires_at_idx').on(table.expires_at),
		// `invalidateUserSessions` and the cascade on user delete.
		index('sessions_user_id_idx').on(table.user_id),
		// Idle timeout in `sweepExpired`.
		index('sessions_last_seen_at_idx').on(table.last_seen_at),
	],
)

export const auth_states = pgTable(
	'auth_states',
	{
		state: text('state').primaryKey(),
		verifier: text('verifier').notNull(),
		expires_at: bigint('expires_at', { mode: 'number' }).notNull(),
	},
	(table) => [index('auth_states_expires_at_idx').on(table.expires_at)],
)

/**
 * `jsonb` that hands values to the driver as-is. Drizzle's own `jsonb`
 * stringifies first, and Bun's SQL driver then stores that string as a JSON
 * string instead of an object.
 */
const jsonb = customType<{ data: unknown; driverData: unknown }>({
	dataType: () => 'jsonb',
	toDriver: (value: unknown): unknown => value,
})

// Passkeys (WebAuthn credentials) an account signs in with instead of its
// password. `credential_id` and `public_key` are base64url; `counter` is the
// authenticator's signature counter (stays 0 for synced passkeys).
export const passkeys = pgTable(
	'passkeys',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		user_id: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		credential_id: text('credential_id').notNull().unique(),
		public_key: text('public_key').notNull(),
		counter: bigint('counter', { mode: 'number' }).notNull(),
		transports: jsonb('transports').$type<string[]>().notNull(),
		created_at: bigint('created_at', { mode: 'number' }).notNull(),
		last_used_at: bigint('last_used_at', { mode: 'number' }),
	},
	(table) => [index('passkeys_user_id_idx').on(table.user_id)],
)

// Single-use WebAuthn challenges. `user_id` is the account adding a passkey;
// null = sign-in, where the account is only known from the answer.
export const passkey_challenges = pgTable(
	'passkey_challenges',
	{
		challenge: text('challenge').primaryKey(),
		user_id: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
		expires_at: bigint('expires_at', { mode: 'number' }).notNull(),
	},
	(table) => [
		index('passkey_challenges_expires_at_idx').on(table.expires_at),
		index('passkey_challenges_user_id_idx').on(table.user_id),
	],
)

// Security audit trail (admin-only view). `event` is service-enforced
// (`AuditEventSchema`). `username` keeps the name as typed, so failed
// attempts against unknown accounts stay visible; `user_id` is set only
// when it resolved to an account and survives its deletion as NULL.
// `ip` is the socket peer; `forwarded_for` the raw, client-controlled
// `X-Forwarded-For` header, kept separately so a spoofed header never
// replaces the address the connection actually came from.
export const audit_log = pgTable(
	'audit_log',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		created_at: bigint('created_at', { mode: 'number' }).notNull(),
		event: text('event').notNull(),
		username: text('username').notNull(),
		user_id: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
		/** `AuditDetail`: the target account or the external device write. */
		detail: jsonb('detail'),
		ip: text('ip').notNull(),
		forwarded_for: text('forwarded_for'),
		user_agent: text('user_agent'),
	},
	(table) => [
		index('audit_log_created_at_id_idx').on(table.created_at, table.id),
		// Event filter and sort of `listAuditLog`.
		index('audit_log_event_idx').on(table.event),
		// `ON DELETE SET NULL` on user delete.
		index('audit_log_user_id_idx')
			.on(table.user_id)
			.where(sql`${table.user_id} IS NOT NULL`),
	],
)

// ---------------------------------------------------------------------------
// P1: tenants / sites / locations. Tenants are documentation labels only —
// no row-level isolation; grouping is by nullable FK, delete-blocked when
// children exist (enforced in the service layer, not by FK cascade).
// ---------------------------------------------------------------------------

// Tenant groups are flat (no nesting) and own no inventory: they only
// bundle tenants so several can be selected at once. A tenant sits in at
// most one group; group delete is blocked while tenants reference it.
export const tenant_groups = pgTable(
	'tenant_groups',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		name: text('name').notNull(),
		description: text('description'),
		comments: text('comments'),
	},
	(table) => [index('tenant_groups_name_idx').on(table.name)],
)

export const tenants = pgTable(
	'tenants',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		tenant_group_id: integer('tenant_group_id').references(() => tenant_groups.id),
		name: text('name').notNull(),
		customer_number: text('customer_number').unique(),
		website: text('website'),
		// Company-wide mail addresses (first = primary, its domain completes
		// employee addresses) and phone numbers, in display order.
		emails: jsonb('emails')
			.$type<TenantEmail[]>()
			.notNull()
			.default(sql`'[]'::jsonb`),
		phones: jsonb('phones')
			.$type<TenantPhone[]>()
			.notNull()
			.default(sql`'[]'::jsonb`),
		comments: text('comments'),
		// Not a billed customer: objects without a contract are no billing
		// finding (`not_contracted`).
		billing_ignored: boolean('billing_ignored').notNull().default(false),
		// Customer logo: a tenant-owned attachment, removed with the tenant.
		logo_attachment_id: integer('logo_attachment_id').references(
			(): AnyPgColumn => attachments.id,
			{ onDelete: 'set null' },
		),
	},
	(table) => [
		index('tenants_name_idx').on(table.name),
		index('tenants_tenant_group_id_idx').on(table.tenant_group_id),
	],
)

// Site groups are flat (no nesting): a named bundle of sites.
export const site_groups = pgTable(
	'site_groups',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		tenant_id: integer('tenant_id').references(() => tenants.id),
		name: text('name').notNull(),
		description: text('description'),
		comments: text('comments'),
	},
	(table) => [
		index('site_groups_tenant_id_idx').on(table.tenant_id),
		index('site_groups_name_idx').on(table.name),
	],
)

export const sites = pgTable(
	'sites',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		// Required: the operator's own sites belong to an internal tenant.
		tenant_id: integer('tenant_id')
			.notNull()
			.references(() => tenants.id),
		site_group_id: integer('site_group_id').references(() => site_groups.id),
		name: text('name').notNull(),
		description: text('description'),
		comments: text('comments'),
		physical_street: text('physical_street'),
		physical_postcode: text('physical_postcode'),
		physical_city: text('physical_city'),
		shipping_street: text('shipping_street'),
		shipping_postcode: text('shipping_postcode'),
		shipping_city: text('shipping_city'),
	},
	(table) => [
		index('sites_tenant_id_idx').on(table.tenant_id),
		index('sites_site_group_id_idx').on(table.site_group_id),
		index('sites_name_idx').on(table.name),
	],
)

export const locations = pgTable(
	'locations',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		site_id: integer('site_id')
			.notNull()
			.references(() => sites.id),
		parent_id: integer('parent_id').references((): AnyPgColumn => locations.id),
		// Copy of the site's tenant (service layer).
		tenant_id: integer('tenant_id')
			.notNull()
			.references(() => tenants.id),
		name: text('name').notNull(),
		type: text('type', { enum: LOCATION_TYPES }).notNull().default('other'),
		// Storey in the building (the parent, or the site for a top-level floor):
		// orders the stacked floor plans, unique per building; null when not stacked.
		level: integer('level'),
		description: text('description'),
	},
	(table) => [
		index('locations_site_id_idx').on(table.site_id),
		index('locations_parent_id_idx').on(table.parent_id),
		index('locations_tenant_id_idx').on(table.tenant_id),
		// Target of the composite FK of `employee_desks`.
		unique('locations_id_tenant_id_unique').on(table.id, table.tenant_id),
	],
)

// Employees: contact persons of tenants (NetBox-style contacts). Each has a
// home tenant (`tenant_id`); `whole_group` extends it to every tenant of the
// home tenant's group. The resulting memberships are kept in
// `employee_tenants` by the service layer. Inactive (`active` false) employees stay
// listed but are never reported as missing in an external system. `name` is generated
// from first + last name, so lists, search and the changelog treat employees
// like every other named row.
export const employees = pgTable(
	'employees',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		first_name: text('first_name'),
		last_name: text('last_name').notNull(),
		name: text('name')
			.notNull()
			.generatedAlwaysAs(sql`btrim(coalesce(first_name, '') || ' ' || last_name)`),
		// `mr` (Herr) / `ms` (Frau); null when unknown.
		salutation: text('salutation', { enum: EMPLOYEE_SALUTATIONS }),
		// Home tenant: its mail domain and main number apply.
		tenant_id: integer('tenant_id')
			.notNull()
			.references(() => tenants.id),
		// Also a member of the other tenants of the home tenant's group.
		whole_group: boolean('whole_group').notNull().default(false),
		// Job title / function (`Managing director`, …).
		title: text('title'),
		// Mail addresses (first = primary) and phone numbers, in display order.
		emails: jsonb('emails')
			.$type<EmployeeEmail[]>()
			.notNull()
			.default(sql`'[]'::jsonb`),
		phones: jsonb('phones')
			.$type<EmployeePhone[]>()
			.notNull()
			.default(sql`'[]'::jsonb`),
		active: boolean('active').notNull().default(true),
		description: text('description'),
		comments: text('comments'),
	},
	(table) => [
		index('employees_name_idx').on(table.name),
		index('employees_tenant_id_idx').on(table.tenant_id),
	],
)

// Tenant memberships of employees, derived from `employees.tenant_id` and
// `whole_group` (service layer), ordered by `position` (0 = home tenant).
// Memberships go with their employee (cascade); tenant delete is blocked
// while home employees or assignments exist (service layer). Device and VM
// assignments reference a membership, so a contact never belongs to another
// tenant than the object it is assigned to.
export const employee_tenants = pgTable(
	'employee_tenants',
	{
		employee_id: integer('employee_id')
			.notNull()
			.references(() => employees.id, { onDelete: 'cascade' }),
		tenant_id: integer('tenant_id')
			.notNull()
			.references(() => tenants.id),
		position: integer('position').notNull().default(0),
	},
	(table) => [
		primaryKey({ columns: [table.employee_id, table.tenant_id] }),
		index('employee_tenants_tenant_id_idx').on(table.tenant_id),
	],
)

// Contact persons of a tenant: employees designated for it, edited on the
// employee (its title says what for). The (employee_id, tenant_id) FK requires a
// membership in the tenant, so the employee form drops them with the
// membership. Deleting the tenant or employee drops them; the service removes
// them before the memberships.
export const tenant_contacts = pgTable(
	'tenant_contacts',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		tenant_id: integer('tenant_id')
			.notNull()
			.references(() => tenants.id, { onDelete: 'cascade' }),
		employee_id: integer('employee_id').notNull(),
	},
	(table) => [
		// No plain index on `tenant_id`: the unique constraint leads with it.
		index('tenant_contacts_employee_id_idx').on(table.employee_id),
		unique('tenant_contacts_tenant_employee_unique').on(table.tenant_id, table.employee_id),
		foreignKey({
			name: 'tenant_contacts_employee_tenant_fk',
			columns: [table.employee_id, table.tenant_id],
			foreignColumns: [employee_tenants.employee_id, employee_tenants.tenant_id],
		}),
	],
)

// ---------------------------------------------------------------------------
// P2: racks. Occupancy is enforced in the service layer so the math stays
// unit-testable without a database.
// ---------------------------------------------------------------------------

export const racks = pgTable(
	'racks',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		site_id: integer('site_id')
			.notNull()
			.references(() => sites.id),
		location_id: integer('location_id').references(() => locations.id),
		tenant_id: integer('tenant_id').references(() => tenants.id),
		rack_type_id: integer('rack_type_id').references(() => rack_types.id),
		name: text('name').notNull(),
		description: text('description'),
	},
	(table) => [
		index('racks_site_id_idx').on(table.site_id),
		index('racks_location_id_idx').on(table.location_id),
		index('racks_tenant_id_idx').on(table.tenant_id),
		index('racks_rack_type_id_idx').on(table.rack_type_id),
		index('racks_name_idx').on(table.name),
	],
)

// ---------------------------------------------------------------------------
// P3: manufacturers / device templates. A device type belongs to one
// manufacturer; its interface stubs (`{prefix, count}`) expand into concrete
// interface names (`prefix1..prefix{count}`) when a device is instantiated
// in P4. Deletes are blocked while dependents exist (service layer), so FKs
// carry no cascade.
// ---------------------------------------------------------------------------

export const manufacturers = pgTable(
	'manufacturers',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		name: text('name').notNull().unique(),
		description: text('description'),
		website: text('website'),
		comments: text('comments'),
	},
	// No plain index on `name`: the unique constraint's index serves lookups.
)

export const rack_types = pgTable(
	'rack_types',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		manufacturer_id: integer('manufacturer_id')
			.notNull()
			.references(() => manufacturers.id),
		model: text('model').notNull(),
		form_factor: text('form_factor').notNull(),
		// Mounting width in inches; the only supported value today is 19.
		width: integer('width').notNull().default(19),
		u_height: integer('u_height').notNull(),
		description: text('description'),
		comments: text('comments'),
	},
	(table) => [
		index('rack_types_model_idx').on(table.model),
		// Leads with `manufacturer_id`, so it also serves lookups by manufacturer.
		uniqueIndex('rack_types_manufacturer_model_idx').on(table.manufacturer_id, table.model),
	],
)

export const device_types = pgTable(
	'device_types',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		manufacturer_id: integer('manufacturer_id')
			.notNull()
			.references(() => manufacturers.id),
		model: text('model').notNull(),
		// Built-in types (`UNKNOWN_DEVICE_TYPE_KEY`) carry their key; they are
		// seeded by migration and can be neither renamed nor deleted.
		key: text('key').unique(),
		// Rack units consumed on mount (at least 1 U). Shelves are a
		// separate table and never device types.
		u_height: integer('u_height').notNull().default(1),
		// NetBox `is_full_depth`: false = half-depth.
		is_full_depth: boolean('is_full_depth').notNull().default(true),
		part_number: text('part_number'),
		spec_url: text('spec_url'),
		// Last day the manufacturer supports the model.
		eol_date: date('eol_date', { mode: 'string' }),
		description: text('description'),
		comments: text('comments'),
		// Role preselected when instantiating a device of this type. Only a
		// form default, so deleting the role just clears it.
		default_device_role_id: integer('default_device_role_id').references(
			(): AnyPgColumn => device_roles.id,
			{ onDelete: 'set null' },
		),
	},
	(table) => [
		index('device_types_model_idx').on(table.model),
		// Leads with `manufacturer_id`, so it also serves lookups by manufacturer.
		uniqueIndex('device_types_manufacturer_model_idx').on(table.manufacturer_id, table.model),
		// Device role list: device types per role.
		index('device_types_default_device_role_id_idx').on(table.default_device_role_id),
	],
)

export const device_type_interfaces = pgTable(
	'device_type_interfaces',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		device_type_id: integer('device_type_id')
			.notNull()
			.references(() => device_types.id),
		prefix: text('prefix').notNull(),
		count: integer('count').notNull().default(1),
		// Minimum digits of the index, zero-padded (2: `eth01..eth24`).
		digits: integer('digits').notNull().default(1),
		// First index (0: `eth0..`, 17: `Port 17..`).
		start: integer('start').notNull().default(1),
		kind: text('kind').notNull().default('ethernet'),
		// Pass-through side (`PORT_SIDES`); null is a normal port.
		side: text('side', { enum: PORT_SIDES }),
		// Positions of each expanded rear port (> 1 only on rear stubs).
		positions: integer('positions').notNull().default(1),
		// Front stubs: the rear stub they map onto and the first slot they
		// take (see `packages/shared/src/device_type/stubs.ts`). Rear stub delete is blocked
		// while front stubs reference it (service layer).
		rear_stub_id: integer('rear_stub_id').references(
			(): AnyPgColumn => device_type_interfaces.id,
		),
		rear_position: integer('rear_position').notNull().default(1),
		// Power inputs: NetBox `maximum_draw`, in watts.
		maximum_draw: integer('maximum_draw'),
		// Network interfaces: `POE_MODES` / `POE_TYPES`; a type needs a mode.
		poe_mode: text('poe_mode', { enum: POE_MODES }),
		poe_type: text('poe_type', { enum: POE_TYPES }),
	},
	(table) => [
		index('device_type_interfaces_type_id_idx').on(table.device_type_id),
		index('device_type_interfaces_rear_stub_id_idx').on(table.rear_stub_id),
		check(
			'device_type_interfaces_side_check',
			sql`${table.positions} >= 1 AND ${table.rear_position} >= 1 AND (${table.side} IS NULL OR ${table.side} IN ('front', 'rear')) AND (${table.positions} = 1 OR ${table.side} IS NOT DISTINCT FROM 'rear') AND ((${table.side} IS NOT DISTINCT FROM 'front') = (${table.rear_stub_id} IS NOT NULL))`,
		),
		check(
			'device_type_interfaces_power_check',
			sql`(${table.maximum_draw} IS NULL OR ${table.maximum_draw} >= 1) AND (${table.poe_type} IS NULL OR ${table.poe_mode} IS NOT NULL)`,
		),
		check('device_type_interfaces_digits_check', sql`${table.digits} BETWEEN 1 AND 4`),
		check('device_type_interfaces_start_check', sql`${table.start} BETWEEN 0 AND 9999`),
	],
)

// ---------------------------------------------------------------------------
// P3b: device roles (NetBox-style functional roles: `Server`, `Switch`, …).
// Shared catalog data (no tenant column): every device carries exactly one;
// role delete is blocked while devices reference it (service layer), so the
// FK carries no cascade. Roles nest via `parent_id`; delete is likewise
// blocked while child roles exist.
// ---------------------------------------------------------------------------

export const device_roles = pgTable(
	'device_roles',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		parent_id: integer('parent_id').references((): AnyPgColumn => device_roles.id),
		name: text('name').notNull().unique(),
		description: text('description'),
		icon: text('icon', { enum: DEVICE_ROLE_ICONS }),
		// Devices of this role may host virtual machines. The built-in
		// `pc` and `server` roles start with it set (migration).
		can_host_vms: boolean('can_host_vms').notNull().default(false),
		// Built-in roles (`DEVICE_ROLE_KEYS`) carry their key; they are seeded
		// by migration and can be neither renamed nor deleted.
		key: text('key').unique(),
		// UI hint where devices of this role are assigned (never enforced).
		assignment: text('assignment', { enum: DEVICE_ROLE_ASSIGNMENTS }),
	},
	(table) => [index('device_roles_parent_id_idx').on(table.parent_id)],
)

// ---------------------------------------------------------------------------
// P3c: service catalog (MSP operations). Shared catalog data like device
// roles: readable by every authenticated user, writable only by global
// editors/admins.
// - priorities: ticket priorities; `rank` 1 = most
//   urgent (not unique, ties sort by name). Delete is blocked while a
//   service level has a target for the priority.
// - service_levels: SLA = service hours (`ServiceWindow[]`, at most one
//   window per ISO weekday) + optional federal-state holiday calendar +
//   one target row per priority. Targets go with their service level
//   (cascade) and are written as a whole set.
// - managed_bundles: managed-service bundles (`Workplace`, `Server`, …).
//   `device_rules` (`BundleRules`) picks the devices, VMs and employees
//   that fall under a bundle and the metrics each rule group bills; an
//   object may fall under several. Roles are delete-blocked while rules
//   reference them (service layer, `db/bundle_rules.ts`).
// - tenant_bundles: the bundles a tenant has contracted, each with its
//   SLA; a device's SLA is the one of its tenant's contract for its bundle.
//   Written as a whole set with the tenant and gone with it (cascade);
//   bundle and service level delete is blocked while contracts use them.
// ---------------------------------------------------------------------------

export const priorities = pgTable(
	'priorities',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		name: text('name').notNull().unique(),
		rank: integer('rank').notNull(),
		color: text('color').notNull().default('#6b7280'),
		description: text('description'),
	},
	(table) => [index('priorities_rank_idx').on(table.rank)],
)

export const service_levels = pgTable(
	'service_levels',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		name: text('name').notNull().unique(),
		description: text('description'),
		service_hours: jsonb('service_hours')
			.$type<ServiceWindow[]>()
			.notNull()
			.default(sql`'[]'::jsonb`),
		holiday_region: text('holiday_region', { enum: HOLIDAY_REGIONS }),
	},
	// No plain index on `name`: the unique constraint's index serves lookups.
)

export const service_level_targets = pgTable(
	'service_level_targets',
	{
		service_level_id: integer('service_level_id')
			.notNull()
			.references(() => service_levels.id, { onDelete: 'cascade' }),
		priority_id: integer('priority_id')
			.notNull()
			.references(() => priorities.id),
		response_minutes: integer('response_minutes').notNull(),
		// NULL = best effort (no committed resolution time).
		resolution_minutes: integer('resolution_minutes'),
		// The clock also runs outside the service hours (24/7).
		around_the_clock: boolean('around_the_clock').notNull().default(false),
	},
	(table) => [
		primaryKey({ columns: [table.service_level_id, table.priority_id] }),
		index('service_level_targets_priority_id_idx').on(table.priority_id),
	],
)

export const managed_bundles = pgTable('managed_bundles', {
	id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
	name: text('name').notNull().unique(),
	description: text('description'),
	// The contract metrics (`CONTRACT_BILLING_METRICS`: base price) in
	// display order; the object metrics are set per rule group.
	billing_metrics: jsonb('billing_metrics')
		.$type<BillingMetricConfig[]>()
		.notNull()
		.default(sql`'[]'::jsonb`),
	// Alternatives (OR) of condition groups (AND), each with the object
	// metrics it bills; validated by `BundleRulesSchema` on write.
	device_rules: jsonb('device_rules')
		.$type<BundleRules>()
		.notNull()
		.default(sql`'[]'::jsonb`),
})

export const tenant_bundles = pgTable(
	'tenant_bundles',
	{
		tenant_id: integer('tenant_id')
			.notNull()
			.references(() => tenants.id, { onDelete: 'cascade' }),
		managed_bundle_id: integer('managed_bundle_id')
			.notNull()
			.references(() => managed_bundles.id),
		service_level_id: integer('service_level_id')
			.notNull()
			.references(() => service_levels.id),
	},
	(table) => [
		primaryKey({ columns: [table.tenant_id, table.managed_bundle_id] }),
		index('tenant_bundles_managed_bundle_id_idx').on(table.managed_bundle_id),
		index('tenant_bundles_service_level_id_idx').on(table.service_level_id),
	],
)

// ---------------------------------------------------------------------------
// P4: devices / interfaces. Placement is exactly one of:
// | unracked           | rack null | position null | any u_height |
// | rack-assigned only | rack set  | position null | any          |
// | U-mounted          | rack set  | position set  | >= 1         |
// | on a shelf         | rack set  | position null | shelf set    |
// Shelves are a separate table (`shelves`) and compete for U space:
// a device mount overlapping a shelf's blocked span is rejected (service
// layer), and vice versa. Devices placed on a shelf (`shelf_id`) consume no
// U of their own; their rack is always the shelf's rack. Interface rows are
// expanded from template stubs at create time; P5 cables flip `connected`.
// Deletes of racks/device-types are blocked while devices reference them
// (service layer); device delete removes its interfaces in the same
// transaction.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Clusters: devices (nodes) that run VMs as one host, e.g. HCI systems such as
// terraXaler. A device is a node of at most one cluster; VMs of a cluster
// belong to it as a whole, not to a node (they move between nodes). Nodes and
// VMs share the cluster's tenant (composite FKs), which is fixed.
// ---------------------------------------------------------------------------

export const clusters = pgTable(
	'clusters',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		tenant_id: integer('tenant_id')
			.notNull()
			.references(() => tenants.id),
		name: text('name').notNull(),
		description: text('description'),
		comments: text('comments'),
	},
	(table) => [
		// Target of the composite FKs of `devices` and `virtual_machines`.
		unique('clusters_id_tenant_id_unique').on(table.id, table.tenant_id),
		unique('clusters_tenant_name_unique').on(table.tenant_id, table.name),
		index('clusters_name_idx').on(table.name),
	],
)

export const devices = pgTable(
	'devices',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		device_type_id: integer('device_type_id')
			.notNull()
			.references(() => device_types.id),
		// NetBox-style functional role (`Server`, `Switch`, …). Required:
		// every device carries exactly one. Delete-blocked while referenced
		// (service layer in `db/device_roles.ts`), so the FK carries no cascade.
		device_role_id: integer('device_role_id')
			.notNull()
			.references(() => device_roles.id),
		site_id: integer('site_id').references(() => sites.id),
		location_id: integer('location_id').references(() => locations.id),
		rack_id: integer('rack_id').references(() => racks.id),
		// Rack face the device is mounted on (`front`/`rear`); only
		// meaningful for rack-mounted devices, otherwise null.
		face: text('face'),
		// Bottom-U, 1-based. Occupies position_u..position_u+u_height-1 where
		// the height comes from the device-type template.
		position_u: integer('position_u'),
		// Shelf the device sits on (never U-mounted at the same time).
		shelf_id: integer('shelf_id').references((): AnyPgColumn => shelves.id),
		status: text('status', { enum: DEVICE_STATUSES }).notNull().default('active'),
		name: text('name').notNull(),
		serial: text('serial'),
		// Last day of the warranty of this unit.
		warranty_end: date('warranty_end', { mode: 'string' }),
		// Six digits (see `DEVICE_ID_PATTERN`), assigned in conex.
		device_id: text('device_id').unique(),
		tenant_id: integer('tenant_id').references(() => tenants.id),
		// Cluster the device is a node of; its VMs then run on the cluster.
		cluster_id: integer('cluster_id'),
		// Assigned contacts live in `device_employees`, modules in `object_modules`.
		description: text('description'),
	},
	(table) => [
		// Target of the `device_employees` composite FK.
		unique('devices_id_tenant_id_unique').on(table.id, table.tenant_id),
		index('devices_type_id_idx').on(table.device_type_id),
		index('devices_device_role_id_idx').on(table.device_role_id),
		index('devices_site_id_idx').on(table.site_id),
		index('devices_location_id_idx').on(table.location_id),
		index('devices_rack_id_idx').on(table.rack_id),
		index('devices_shelf_id_idx').on(table.shelf_id),
		index('devices_tenant_id_idx').on(table.tenant_id),
		index('devices_cluster_id_idx').on(table.cluster_id),
		foreignKey({
			name: 'devices_cluster_tenant_fk',
			columns: [table.cluster_id, table.tenant_id],
			foreignColumns: [clusters.id, clusters.tenant_id],
		}),
		index('devices_status_idx').on(table.status),
		index('devices_name_idx').on(table.name),
		// Device list and global search: name, device id, serial.
		trigramIndex('devices_name_trgm_idx', table.name),
		trigramIndex('devices_device_id_trgm_idx', table.device_id),
		trigramIndex('devices_serial_trgm_idx', table.serial),
		check(
			'devices_device_id_format',
			sql`${table.device_id} ~ '^[0-9]{6}$' AND ${table.device_id} <> '000000'`,
		),
		// The composite FK is not checked for a null tenant.
		check(
			'devices_cluster_requires_tenant',
			sql`${table.cluster_id} IS NULL OR ${table.tenant_id} IS NOT NULL`,
		),
	],
)

// Contacts assigned to a device. `tenant_id` mirrors the device's tenant:
// the (device_id, tenant_id) FK cascades a tenant change of the device, and
// the (employee_id, tenant_id) FK then requires every assigned employee to
// be a member of the new tenant, so a move or a membership removal is
// refused while an assignment would leave the tenant. A device without a
// tenant can have no assignment (tenant_id is NOT NULL). Deleting the device
// drops its assignments.
export const device_employees = pgTable(
	'device_employees',
	{
		device_id: integer('device_id').notNull(),
		employee_id: integer('employee_id').notNull(),
		tenant_id: integer('tenant_id').notNull(),
	},
	(table) => [
		primaryKey({ columns: [table.device_id, table.employee_id] }),
		index('device_employees_employee_id_idx').on(table.employee_id),
		foreignKey({
			name: 'device_employees_device_tenant_fk',
			columns: [table.device_id, table.tenant_id],
			foreignColumns: [devices.id, devices.tenant_id],
		})
			.onDelete('cascade')
			.onUpdate('cascade'),
		foreignKey({
			name: 'device_employees_employee_tenant_fk',
			columns: [table.employee_id, table.tenant_id],
			foreignColumns: [employee_tenants.employee_id, employee_tenants.tenant_id],
		}),
	],
)

// Employees sit at desks (locations of type `desk`, service layer). Many to
// many: shared desks have several employees, an employee several desks. A
// desk's devices are used by its employees. Like `device_employees` the rows
// carry the tenant, so an employee only sits at desks of a tenant they belong
// to: a tenant change of the location or a removed membership that would break
// this is refused (service layer checks first, the FK is the backstop). The
// employee's delete removes the rows in the service; deleting the location
// drops its assignments, and a changed tenant of the location is carried along.
export const employee_desks = pgTable(
	'employee_desks',
	{
		employee_id: integer('employee_id').notNull(),
		location_id: integer('location_id').notNull(),
		tenant_id: integer('tenant_id').notNull(),
	},
	(table) => [
		primaryKey({ columns: [table.employee_id, table.location_id] }),
		index('employee_desks_location_id_idx').on(table.location_id),
		foreignKey({
			name: 'employee_desks_location_tenant_fk',
			columns: [table.location_id, table.tenant_id],
			foreignColumns: [locations.id, locations.tenant_id],
		})
			.onDelete('cascade')
			.onUpdate('cascade'),
		foreignKey({
			name: 'employee_desks_employee_tenant_fk',
			columns: [table.employee_id, table.tenant_id],
			foreignColumns: [employee_tenants.employee_id, employee_tenants.tenant_id],
		}),
	],
)

// ---------------------------------------------------------------------------
// Virtual machines. A VM runs on a host device, or has no host (IaaS / cloud).
// A hosted VM always carries its host's tenant: the service layer copies it on
// create and on host change, and a host tenant change re-tenants its VMs in the
// same transaction. Only a hostless VM sets its tenant freely. A device can't
// be deleted while VMs run on it, so the host FK carries no cascade.
// ---------------------------------------------------------------------------

export const virtual_machines = pgTable(
	'virtual_machines',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		// Runs on a device or on a cluster; both null = hostless (cloud / IaaS).
		host_device_id: integer('host_device_id').references(() => devices.id),
		cluster_id: integer('cluster_id'),
		device_role_id: integer('device_role_id')
			.notNull()
			.references(() => device_roles.id),
		status: text('status', { enum: DEVICE_STATUSES }).notNull().default('active'),
		name: text('name').notNull(),
		tenant_id: integer('tenant_id').references(() => tenants.id),
		employee_id: integer('employee_id'),
		// Modules live in `object_modules`.
		description: text('description'),
	},
	(table) => [
		index('virtual_machines_device_role_id_idx').on(table.device_role_id),
		index('virtual_machines_tenant_id_idx').on(table.tenant_id),
		index('virtual_machines_employee_id_idx').on(table.employee_id),
		index('virtual_machines_status_idx').on(table.status),
		index('virtual_machines_name_idx').on(table.name),
		trigramIndex('virtual_machines_name_trgm_idx', table.name),
		// Leads with `host_device_id`, so it also serves lookups by host.
		uniqueIndex('virtual_machines_host_name_idx').on(table.host_device_id, table.name),
		uniqueIndex('virtual_machines_cluster_name_idx').on(table.cluster_id, table.name),
		// Hostless VMs: name unique per tenant. Two partial indexes because
		// NULL tenants never collide in a plain unique index.
		uniqueIndex('virtual_machines_hostless_tenant_name_idx')
			.on(table.tenant_id, table.name)
			.where(
				sql`${table.host_device_id} IS NULL AND ${table.cluster_id} IS NULL AND ${table.tenant_id} IS NOT NULL`,
			),
		uniqueIndex('virtual_machines_hostless_untenanted_name_idx')
			.on(table.name)
			.where(
				sql`${table.host_device_id} IS NULL AND ${table.cluster_id} IS NULL AND ${table.tenant_id} IS NULL`,
			),
		foreignKey({
			name: 'virtual_machines_cluster_tenant_fk',
			columns: [table.cluster_id, table.tenant_id],
			foreignColumns: [clusters.id, clusters.tenant_id],
		}),
		// The composite FK is not checked for a null tenant.
		check(
			'virtual_machines_cluster_requires_tenant',
			sql`${table.cluster_id} IS NULL OR ${table.tenant_id} IS NOT NULL`,
		),
		check(
			'virtual_machines_one_host',
			sql`${table.host_device_id} IS NULL OR ${table.cluster_id} IS NULL`,
		),
		foreignKey({
			name: 'virtual_machines_employee_tenant_fk',
			columns: [table.employee_id, table.tenant_id],
			foreignColumns: [employee_tenants.employee_id, employee_tenants.tenant_id],
		}),
		check(
			'virtual_machines_employee_requires_tenant',
			sql`${table.employee_id} IS NULL OR ${table.tenant_id} IS NOT NULL`,
		),
	],
)

// ---------------------------------------------------------------------------
// Modules (`shared/src/modules.ts`) attached to a device or a VM: one row per
// object and module, with the module's data as jsonb (validated by the
// module's schema on write). Exactly one of the two object columns is set;
// the rows go with their object.
// ---------------------------------------------------------------------------

export const object_modules = pgTable(
	'object_modules',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		module: text('module', { enum: MODULE_KEYS }).notNull(),
		device_id: integer('device_id').references(() => devices.id, { onDelete: 'cascade' }),
		virtual_machine_id: integer('virtual_machine_id').references(() => virtual_machines.id, {
			onDelete: 'cascade',
		}),
		data: jsonb('data')
			.$type<ModuleData>()
			.notNull()
			.default(sql`'{}'::jsonb`),
	},
	(table) => [
		// NULL object columns never collide, so each index covers one kind.
		uniqueIndex('object_modules_device_module_idx').on(table.device_id, table.module),
		uniqueIndex('object_modules_vm_module_idx').on(table.virtual_machine_id, table.module),
		index('object_modules_module_idx').on(table.module),
		check(
			'object_modules_one_object',
			sql`num_nonnulls(${table.device_id}, ${table.virtual_machine_id}) = 1`,
		),
	],
)

// ---------------------------------------------------------------------------
// Customer documents technicians define: an ordered list of sections, each
// with a heading, a text (per customer, fixed or none) and generated data
// blocks (`DocumentTemplateSection`). Global catalog data, like the service
// catalog.
// ---------------------------------------------------------------------------

export const document_templates = pgTable('document_templates', {
	id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
	name: text('name').notNull().unique(),
	description: text('description'),
	cover: boolean('cover').notNull().default(true),
	toc: boolean('toc').notNull().default(true),
	numbered: boolean('numbered').notNull().default(true),
	page_breaks: boolean('page_breaks').notNull().default(false),
	landscape: boolean('landscape').notNull().default(false),
	sections: jsonb('sections')
		.$type<DocumentTemplateSection[]>()
		.notNull()
		.default(sql`'[]'::jsonb`),
})

// ---------------------------------------------------------------------------
// Per-customer section texts of the document templates, one Markdown body per
// template and section key. An empty body means no row. Removed with the
// tenant or the template. A text whose section was removed from its template
// stays, unprinted, and is back when a section with its key returns.
// ---------------------------------------------------------------------------

export const document_texts = pgTable(
	'document_texts',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		tenant_id: integer('tenant_id')
			.notNull()
			.references(() => tenants.id, { onDelete: 'cascade' }),
		template_id: integer('template_id')
			.notNull()
			.references(() => document_templates.id, { onDelete: 'cascade' }),
		section: text('section').notNull(),
		body: text('body').notNull(),
		updated_at: bigint('updated_at', { mode: 'number' }).notNull(),
		updated_by: integer('updated_by').references(() => users.id, { onDelete: 'set null' }),
		// Last save or "reviewed" mark; the text is due for review a while after it.
		reviewed_at: bigint('reviewed_at', { mode: 'number' }).notNull(),
	},
	(table) => [
		// The unique constraint leads with `tenant_id`, so it also serves tenant lookups.
		unique('document_texts_tenant_template_section_unique').on(
			table.tenant_id,
			table.template_id,
			table.section,
		),
		index('document_texts_template_idx').on(table.template_id),
	],
)

// ---------------------------------------------------------------------------
// Network ports of virtual machines: a VM has no interfaces, so these carry
// the same address fields (MAC, IP mode, addresses) as network interfaces.
// ---------------------------------------------------------------------------

export const vm_interfaces = pgTable(
	'vm_interfaces',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		vm_id: integer('vm_id')
			.notNull()
			.references(() => virtual_machines.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		mac: text('mac'),
		ip_mode: text('ip_mode', { enum: IP_MODES }),
		ip_addresses: text('ip_addresses')
			.array()
			.notNull()
			.default(sql`'{}'::text[]`),
	},
	(table) => [
		// Leads with `vm_id`, so it also serves lookups by VM.
		unique('vm_interfaces_vm_name_idx').on(table.vm_id, table.name),
		index('vm_interfaces_address_owner_idx').on(table.vm_id).where(hasPortAddress(table)),
		check('vm_interfaces_ip_check', ipCheckSql(table.ip_mode, table.ip_addresses)),
	],
)

// ---------------------------------------------------------------------------
// Shelves: rack fixtures, fully separate from devices. A shelf mounts at
// `position_u` with `mount_height` U of hardware plus `reserved_height` U of
// clearance directly above the mount. The mount span blocks device mounts
// unless `mount_usable` is set; the reserved span always blocks. Face and
// full-depth behave like device mounts (half-depth shelves on opposite
// faces may share U). Tenant scope is inherited from the rack.
// ---------------------------------------------------------------------------

export const shelves = pgTable(
	'shelves',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		rack_id: integer('rack_id')
			.notNull()
			.references(() => racks.id),
		name: text('name'),
		// Rack face the shelf is mounted on (`front`/`rear`); null occupies
		// both faces.
		face: text('face'),
		// Bottom-U of the mount hardware, 1-based.
		position_u: integer('position_u').notNull(),
		// U height of the mount hardware itself (0 = dummy shelf; mount plus
		// reserved height must be at least 1).
		mount_height: integer('mount_height').notNull().default(1),
		// When set, the mount span stays usable for device mounts; only the
		// reserved span blocks.
		mount_usable: boolean('mount_usable').notNull().default(false),
		// Extra U reserved above the mount (always blocks device mounts).
		reserved_height: integer('reserved_height').notNull().default(0),
		// NetBox `is_full_depth`: false = half-depth.
		is_full_depth: boolean('is_full_depth').notNull().default(true),
		description: text('description'),
	},
	(table) => [
		index('shelves_rack_id_idx').on(table.rack_id),
		index('shelves_name_idx').on(table.name),
	],
)

// Jack (wall outlet) of a patch panel: single-position rear ports of one
// panel grouped behind one faceplate (`interfaces.jack_id`), e.g. a double
// jack with two ports. Its ports share one location (service layer) and the
// jack takes their place on a floor plan. Defined per device, not per type.
export const panel_jacks = pgTable(
	'panel_jacks',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		device_id: integer('device_id')
			.notNull()
			.references(() => devices.id),
		name: text('name').notNull(),
	},
	(table) => [unique('panel_jacks_device_name_idx').on(table.device_id, table.name)],
)

export const interfaces = pgTable(
	'interfaces',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		device_id: integer('device_id')
			.notNull()
			.references(() => devices.id),
		name: text('name').notNull(),
		// Set while `name` is a custom name: the template port this port stands
		// for, so renaming a port on a device does not detach it from its type.
		template_name: text('template_name'),
		kind: text('kind').notNull().default('ethernet'),
		connected: boolean('connected').notNull().default(false),
		enabled: boolean('enabled').notNull().default(true),
		// Patch-panel pass-through side (`PORT_SIDES`); null is a normal port.
		side: text('side', { enum: PORT_SIDES }),
		// Positions (slots) of a rear port; above 1 only on rear ports.
		positions: integer('positions').notNull().default(1),
		// Front ports: the rear port (same device, service layer) and the
		// slot on it they pass through to. Each slot has at most one front
		// port; empty slots are allowed.
		rear_port_id: integer('rear_port_id').references((): AnyPgColumn => interfaces.id),
		rear_port_position: integer('rear_port_position'),
		// Outlets (single-position rear ports): the room the installation
		// cable ends in, independent of the panel's own location. A placed
		// outlet takes it from its floor plan (the linked room its marker
		// lies in, else the plan's location; `inferOutletLocations`). Location
		// delete is blocked while unplaced outlets reference it (service layer).
		location_id: integer('location_id').references(() => locations.id, {
			onDelete: 'set null',
		}),
		// Patch-panel ports: false = only part of the panel, not wired up
		// (yet). Informational; cables may still be connected.
		patched: boolean('patched').notNull().default(true),
		// Outlets only: the jack the port sits in with others of its panel
		// (same device, service layer). The jack's ports share `location_id`.
		jack_id: integer('jack_id').references(() => panel_jacks.id),
		// Network ports only (service layer: kind not in `OTHER_PORT_KINDS`,
		// no `side`). `ip_mode` static = at least one address; none or dhcp =
		// no address.
		mac: text('mac'),
		ip_mode: text('ip_mode', { enum: IP_MODES }),
		ip_addresses: text('ip_addresses')
			.array()
			.notNull()
			.default(sql`'{}'::text[]`),
		// Network ports only: the provider hand-off (DSL, fiber, cable), where
		// the network ends; `wan_provider` names the line, only on WAN ports.
		wan: boolean('wan').notNull().default(false),
		wan_provider: text('wan_provider'),
	},
	(table) => [
		index('interfaces_address_owner_idx').on(table.device_id).where(hasPortAddress(table)),
		check('interfaces_ip_check', ipCheckSql(table.ip_mode, table.ip_addresses)),
		index('interfaces_jack_id_idx').on(table.jack_id),
		index('interfaces_location_id_idx').on(table.location_id),
		check(
			'interfaces_location_check',
			sql`${table.location_id} IS NULL OR (${table.side} IS NOT DISTINCT FROM 'rear' AND ${table.positions} = 1)`,
		),
		// No trigram indexes: the interface list search ORs in the device name
		// (another table), so no index on interfaces could serve it.
		check(
			'interfaces_jack_check',
			sql`${table.jack_id} IS NULL OR (${table.side} IS NOT DISTINCT FROM 'rear' AND ${table.positions} = 1)`,
		),
		// Leads with `device_id`, so it also serves lookups by device.
		unique('interfaces_device_name_idx')
			.on(table.device_id, table.side, table.name)
			.nullsNotDistinct(),
		uniqueIndex('interfaces_rear_port_position_idx').on(
			table.rear_port_id,
			table.rear_port_position,
		),
		check(
			'interfaces_side_check',
			sql`${table.positions} >= 1 AND (${table.side} IS NULL OR ${table.side} IN ('front', 'rear')) AND (${table.positions} = 1 OR ${table.side} IS NOT DISTINCT FROM 'rear') AND ((${table.side} IS NOT DISTINCT FROM 'front') = (${table.rear_port_id} IS NOT NULL)) AND ((${table.rear_port_id} IS NULL) = (${table.rear_port_position} IS NULL)) AND (${table.rear_port_position} IS NULL OR ${table.rear_port_position} >= 1)`,
		),
	],
)

// ---------------------------------------------------------------------------
// P5: cables (L1). A cable links exactly two distinct interfaces; each
// interface appears on at most one cable (unique on both ends, enforced here
// and in the service layer). `connected` on both interfaces flips true on
// connect and back to false on cable delete; it is never edited directly.
// Same-device links are allowed when the interfaces differ (v1); only the
// same interface twice is rejected.
// ---------------------------------------------------------------------------

export const cables = pgTable(
	'cables',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		a_interface_id: integer('a_interface_id')
			.notNull()
			.unique()
			.references(() => interfaces.id),
		b_interface_id: integer('b_interface_id')
			.notNull()
			.unique()
			.references(() => interfaces.id),
		status: text('status').notNull().default('connected'),
		kind: text('kind'),
		label: text('label'),
		description: text('description'),
	},
	(table) => [
		// No plain indexes on `a_interface_id` / `b_interface_id`: their unique
		// constraints' indexes serve lookups.
		index('cables_status_idx').on(table.status),
		trigramIndex('cables_label_trgm_idx', table.label),
		trigramIndex('cables_kind_trgm_idx', table.kind),
	],
)

// ---------------------------------------------------------------------------
// Wireless networks (SSIDs) of a tenant, optionally limited to one site. Wi-Fi
// ports take part as access point (broadcast, any number of networks) or as
// client (joins at most one). A membership needs the port's device in the
// network's tenant (and site, when set) and a Wi-Fi port kind; rows that stop
// matching are pruned (`pruneWirelessMemberships`). Memberships go with
// their port or network. Point-to-point radio links stay cables.
// ---------------------------------------------------------------------------

export const wireless_networks = pgTable(
	'wireless_networks',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		tenant_id: integer('tenant_id')
			.notNull()
			.references(() => tenants.id),
		site_id: integer('site_id').references(() => sites.id),
		// The SSID.
		name: text('name').notNull(),
		security: text('security', { enum: WIRELESS_SECURITIES })
			.notNull()
			.default('wpa2-personal'),
		bands: text('bands', { enum: WIRELESS_BANDS })
			.array()
			.notNull()
			.default(sql`'{}'::text[]`),
		vlan: integer('vlan'),
		hidden: boolean('hidden').notNull().default(false),
		guest: boolean('guest').notNull().default(false),
		description: text('description'),
		comments: text('comments'),
	},
	(table) => [
		index('wireless_networks_site_id_idx').on(table.site_id),
		index('wireless_networks_name_idx').on(table.name),
		// One SSID per tenant and site (or tenant-wide). Leads with `tenant_id`,
		// so it also serves lookups by tenant.
		unique('wireless_networks_tenant_site_name_unique')
			.on(table.tenant_id, table.site_id, table.name)
			.nullsNotDistinct(),
		check(
			'wireless_networks_vlan_check',
			sql`${table.vlan} IS NULL OR ${table.vlan} BETWEEN 1 AND 4094`,
		),
	],
)

export const wireless_memberships = pgTable(
	'wireless_memberships',
	{
		interface_id: integer('interface_id')
			.notNull()
			.references(() => interfaces.id, { onDelete: 'cascade' }),
		wireless_network_id: integer('wireless_network_id')
			.notNull()
			.references(() => wireless_networks.id, { onDelete: 'cascade' }),
		role: text('role', { enum: WIRELESS_ROLES }).notNull(),
	},
	(table) => [
		primaryKey({ columns: [table.interface_id, table.wireless_network_id, table.role] }),
		index('wireless_memberships_network_idx').on(table.wireless_network_id),
		// A port joins at most one network.
		uniqueIndex('wireless_memberships_client_idx')
			.on(table.interface_id)
			.where(sql`${table.role} = 'client'`),
	],
)

// ---------------------------------------------------------------------------
// IP address management. VLANs and subnets belong to a tenant and optionally
// one site, so sites may reuse numbers and address space. Subnets nest by
// their address space alone (no parent column). Addresses in use are read
// from the ports (`interfaces`, `vm_interfaces`); only ranges and reservations
// are stored here and go with their subnet.
// ---------------------------------------------------------------------------

export const vlans = pgTable(
	'vlans',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		tenant_id: integer('tenant_id')
			.notNull()
			.references(() => tenants.id),
		site_id: integer('site_id').references(() => sites.id),
		vid: integer('vid').notNull(),
		name: text('name').notNull(),
		description: text('description'),
		comments: text('comments'),
	},
	(table) => [
		index('vlans_site_id_idx').on(table.site_id),
		// Leads with `tenant_id`, so it also serves lookups by tenant.
		unique('vlans_tenant_site_vid_unique')
			.on(table.tenant_id, table.site_id, table.vid)
			.nullsNotDistinct(),
		check('vlans_vid_check', sql`${table.vid} BETWEEN 1 AND 4094`),
	],
)

export const subnets = pgTable(
	'subnets',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		tenant_id: integer('tenant_id')
			.notNull()
			.references(() => tenants.id),
		site_id: integer('site_id').references(() => sites.id),
		// Same tenant, and the subnet's site when the VLAN has one (service layer).
		vlan_id: integer('vlan_id').references(() => vlans.id),
		cidr: cidr('cidr').notNull(),
		name: text('name'),
		status: text('status', { enum: SUBNET_STATUSES }).notNull().default('active'),
		gateway: inet('gateway'),
		dns_servers: text('dns_servers')
			.array()
			.notNull()
			.default(sql`'{}'::text[]`),
		description: text('description'),
		comments: text('comments'),
	},
	(table) => [
		index('subnets_site_id_idx').on(table.site_id),
		index('subnets_vlan_id_idx').on(table.vlan_id),
		// Leads with `tenant_id`, so it also serves lookups by tenant.
		unique('subnets_tenant_site_cidr_unique')
			.on(table.tenant_id, table.site_id, table.cidr)
			.nullsNotDistinct(),
		check(
			'subnets_gateway_check',
			sql`${table.gateway} IS NULL OR ${table.gateway} <<= ${table.cidr}`,
		),
	],
)

// Ranges of one subnet do not overlap (service layer).
export const ip_ranges = pgTable(
	'ip_ranges',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		subnet_id: integer('subnet_id')
			.notNull()
			.references(() => subnets.id, { onDelete: 'cascade' }),
		kind: text('kind', { enum: IP_RANGE_KINDS }).notNull(),
		start_ip: inet('start_ip').notNull(),
		end_ip: inet('end_ip').notNull(),
		description: text('description'),
	},
	(table) => [
		index('ip_ranges_subnet_id_idx').on(table.subnet_id),
		check('ip_ranges_order_check', sql`${table.start_ip} <= ${table.end_ip}`),
	],
)

// Addresses set aside without a port; with a `mac` a DHCP reservation.
export const ip_reservations = pgTable(
	'ip_reservations',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		subnet_id: integer('subnet_id')
			.notNull()
			.references(() => subnets.id, { onDelete: 'cascade' }),
		address: inet('address').notNull(),
		name: text('name').notNull(),
		mac: text('mac'),
		description: text('description'),
	},
	(table) => [
		// Leads with `subnet_id`, so it also serves lookups by subnet.
		unique('ip_reservations_subnet_address_unique').on(table.subnet_id, table.address),
	],
)

// ---------------------------------------------------------------------------
// Attachments and floor plans. An attachment is an image (PNG / JPEG) owned
// by exactly one site, location or rack, or by a tenant (its customer logo);
// tenant scope comes from that owner. The MSP logo has no owner (`global_settings`
// points at it). The file lives on disk (`storage.ts`, named by `storage_key`), the row
// only holds metadata. Owner deletes remove their attachments and files in the
// service layer, so the owner FKs carry no cascade. A floor plan may use an
// image of its owner as its reference image.
// ---------------------------------------------------------------------------

export const attachments = pgTable(
	'attachments',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		site_id: integer('site_id').references(() => sites.id),
		location_id: integer('location_id').references(() => locations.id),
		rack_id: integer('rack_id').references(() => racks.id),
		tenant_id: integer('tenant_id').references(() => tenants.id),
		// Original file name, for display and download.
		filename: text('filename').notNull(),
		// `image/png` | `image/jpeg`, detected from the magic bytes.
		mime: text('mime', { enum: ATTACHMENT_MIMES }).notNull(),
		size_bytes: integer('size_bytes').notNull(),
		width_px: integer('width_px').notNull(),
		height_px: integer('height_px').notNull(),
		// Random uuid, the file name on disk; a replaced file gets a new one.
		storage_key: text('storage_key').notNull().unique(),
		description: text('description'),
		created_at: bigint('created_at', { mode: 'number' }).notNull(),
		created_by: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
	},
	(table) => [
		check(
			'attachments_owner_check',
			sql`num_nonnulls(${table.site_id}, ${table.location_id}, ${table.rack_id}, ${table.tenant_id}) <= 1`,
		),
		index('attachments_site_id_idx').on(table.site_id),
		index('attachments_location_id_idx').on(table.location_id),
		index('attachments_rack_id_idx').on(table.rack_id),
		index('attachments_tenant_id_idx').on(table.tenant_id),
	],
)

// Drawn floor plan of a site or location, at most one per owner: a
// sheet of `width` × `height` cm with walls, openings (doors, sliding doors,
// windows), sliding doors between two walls, pillars, room dividers (partitions), stairs, cable trays, desks,
// desk groups and rooms drawn on it,
// optionally over a reference image (an attachment of the same owner, placed
// by `reference_frame` in cm). Each kind is one JSON document; an opening
// points at its wall by index, a sliding door between walls at both. Desks and rooms may name a location by id without a
// foreign key: the service checks new links on save and resolves them on
// read, so a link to a deleted location just stops showing.
export const floorplan_drawings = pgTable(
	'floorplan_drawings',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		site_id: integer('site_id')
			.unique()
			.references(() => sites.id, { onDelete: 'cascade' }),
		location_id: integer('location_id')
			.unique()
			.references(() => locations.id, { onDelete: 'cascade' }),
		width: doublePrecision('width').notNull(),
		height: doublePrecision('height').notNull(),
		reference_id: integer('reference_id').references(() => attachments.id, {
			onDelete: 'set null',
		}),
		reference_frame: jsonb('reference_frame').$type<{ x: number; y: number; width: number }>(),
		// Building point (cm) of the sheet's top-left corner, shared by the stacked floors.
		offset_x: doublePrecision('offset_x').notNull().default(0),
		offset_y: doublePrecision('offset_y').notNull().default(0),
		walls: jsonb('walls')
			.$type<
				{ a: [number, number]; b: [number, number]; thickness: number; height: number }[]
			>()
			.notNull()
			.default([]),
		openings: jsonb('openings')
			.$type<
				{
					wall: number
					kind: 'door' | 'sliding_door' | 'window'
					offset: number
					width: number
					hinge: 'start' | 'end'
					side: 'left' | 'right'
					sill: number
					height: number
				}[]
			>()
			.notNull()
			.default([]),
		span_doors: jsonb('span_doors')
			.$type<
				{
					a: { wall: number; offset: number }
					b: { wall: number; offset: number }
					hinge: 'start' | 'end'
					side: 'left' | 'right'
					height: number
				}[]
			>()
			.notNull()
			.default([]),
		pillars: jsonb('pillars')
			.$type<
				{
					center: [number, number]
					shape: 'rect' | 'round'
					width: number
					depth: number
					rotation: number
					height: number
				}[]
			>()
			.notNull()
			.default([]),
		partitions: jsonb('partitions')
			.$type<
				{ a: [number, number]; b: [number, number]; thickness: number; height: number }[]
			>()
			.notNull()
			.default([]),
		stairs: jsonb('stairs')
			.$type<
				{
					a: [number, number]
					b: [number, number]
					width: number
					steps: number
					rise: number
					/** Missing on stairs saved before landings. */
					turns?: [number, number][]
				}[]
			>()
			.notNull()
			.default([]),
		trays: jsonb('trays')
			.$type<
				{
					a: [number, number]
					b: [number, number]
					width: number
					elevation: number
					location_id?: number
				}[]
			>()
			.notNull()
			.default([]),
		desks: jsonb('desks')
			.$type<
				{
					a: [number, number]
					b: [number, number]
					depth: number
					height: number
					location_id?: number
				}[]
			>()
			.notNull()
			.default([]),
		desk_groups: jsonb('desk_groups')
			.$type<
				{
					center: [number, number]
					rotation: number
					arm: number
					depth: number
					curve: number
					height: number
					location_ids: [number | null, number | null, number | null]
				}[]
			>()
			.notNull()
			.default([]),
		rooms: jsonb('rooms')
			.$type<{ points: [number, number][]; location_id?: number; label?: string | null }[]>()
			.notNull()
			.default([]),
		created_at: bigint('created_at', { mode: 'number' }).notNull(),
		updated_at: bigint('updated_at', { mode: 'number' }).notNull(),
	},
	(table) => [
		check(
			'floorplan_drawings_owner_check',
			sql`num_nonnulls(${table.site_id}, ${table.location_id}) = 1`,
		),
		index('floorplan_drawings_reference_id_idx').on(table.reference_id),
	],
)

// Rack, device or outlet (rear port or jack) marker on a floor plan, at
// `x` / `y` cm. Each object sits on at most one plan (unique FK).
export const floorplan_drawing_placements = pgTable(
	'floorplan_drawing_placements',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		drawing_id: integer('drawing_id')
			.notNull()
			.references(() => floorplan_drawings.id, { onDelete: 'cascade' }),
		rack_id: integer('rack_id')
			.unique()
			.references(() => racks.id, { onDelete: 'cascade' }),
		device_id: integer('device_id')
			.unique()
			.references(() => devices.id, { onDelete: 'cascade' }),
		interface_id: integer('interface_id')
			.unique()
			.references(() => interfaces.id, { onDelete: 'cascade' }),
		jack_id: integer('jack_id')
			.unique()
			.references(() => panel_jacks.id, { onDelete: 'cascade' }),
		x: doublePrecision('x').notNull(),
		y: doublePrecision('y').notNull(),
		// Mounting height above the floor, cm: a rack's base, a device's or outlet's center.
		elevation: doublePrecision('elevation').notNull(),
	},
	(table) => [
		check(
			'floorplan_drawing_placements_object_check',
			sql`num_nonnulls(${table.rack_id}, ${table.device_id}, ${table.interface_id}, ${table.jack_id}) = 1`,
		),
		index('floorplan_drawing_placements_drawing_id_idx').on(table.drawing_id),
	],
)

// ---------------------------------------------------------------------------
// Integrations: read-only links to external systems (TANSS; UniFi and
// servereye later). One row per provider in `integrations`; secrets are
// AES-GCM encrypted with a key derived from `auth.appKey` (`keys.ts`) and
// never leave the server. `external_links` maps conex tenants/devices to
// external ids for every provider; `entity_id` is polymorphic (no FK), so
// tenant/device/employee deletes remove their links in the service layer.
// `external_objects` is the last fetched snapshot the report runs against.
// ---------------------------------------------------------------------------

export const integrations = pgTable('integrations', {
	id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
	provider: text('provider').notNull().unique(),
	// NULL for providers without a configurable server / login user.
	base_url: text('base_url'),
	username: text('username'),
	// Provider-specific plain settings (validated per provider).
	settings: jsonb('settings').$type<Record<string, unknown>>().notNull().default({}),
	// `v1.<iv>.<ciphertext+tag>` (base64) of the JSON secrets object
	// (fields per provider: `INTEGRATION_SECRET_FIELDS`).
	secrets: text('secrets').notNull(),
	enabled: boolean('enabled').notNull().default(true),
	created_by: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
	created_at: bigint('created_at', { mode: 'number' }).notNull(),
	updated_at: bigint('updated_at', { mode: 'number' }).notNull(),
	last_login_ok_at: bigint('last_login_ok_at', { mode: 'number' }),
	last_error: text('last_error'),
})

// Device roles an integration matches (each with its descendant roles):
// devices of other roles are left off its matching board, report and auto
// links, unless already linked. No rows: no device is matched.
export const integration_device_roles = pgTable(
	'integration_device_roles',
	{
		integration_id: integer('integration_id')
			.notNull()
			.references(() => integrations.id, { onDelete: 'cascade' }),
		device_role_id: integer('device_role_id')
			.notNull()
			.references(() => device_roles.id, { onDelete: 'cascade' }),
	},
	(table) => [
		primaryKey({ columns: [table.integration_id, table.device_role_id] }),
		index('integration_device_roles_device_role_id_idx').on(table.device_role_id),
	],
)

export const external_links = pgTable(
	'external_links',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		provider: text('provider').notNull(),
		// `tenant` | `device` | `employee` (service-enforced).
		entity_type: text('entity_type').notNull(),
		// conex id; NULL when `state = 'ignored'`.
		entity_id: integer('entity_id'),
		external_id: text('external_id').notNull(),
		external_tenant_id: text('external_tenant_id'),
		// `linked` | `ignored`; `method` is `manual` | `auto`.
		state: text('state').notNull().default('linked'),
		method: text('method').notNull().default('manual'),
		// Device mismatches accepted as they are, per field: hidden from the
		// report while both values stay the same.
		accepted: jsonb('accepted')
			.$type<AcceptedMismatches>()
			.notNull()
			.default(sql`'{}'::jsonb`),
		created_by: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
		created_at: bigint('created_at', { mode: 'number' }).notNull(),
	},
	(table) => [
		uniqueIndex('external_links_external_idx').on(
			table.provider,
			table.entity_type,
			table.external_id,
		),
		index('external_links_entity_idx').on(table.entity_type, table.entity_id),
	],
)

export const external_objects = pgTable(
	'external_objects',
	{
		provider: text('provider').notNull(),
		// `tenant` | `device` | `employee` | `tag`.
		object_type: text('object_type').notNull(),
		external_id: text('external_id').notNull(),
		external_tenant_id: text('external_tenant_id'),
		// Normalized record (`ExternalTenantJson` / `ExternalDeviceJson` /
		// `ExternalEmployeeJson` / `ExternalTag`).
		data: jsonb('data').notNull(),
		fetched_at: bigint('fetched_at', { mode: 'number' }).notNull(),
	},
	(table) => [
		primaryKey({ columns: [table.provider, table.object_type, table.external_id] }),
		index('external_objects_tenant_idx').on(
			table.provider,
			table.object_type,
			table.external_tenant_id,
		),
	],
)

export const sync_runs = pgTable(
	'sync_runs',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		provider: text('provider').notNull(),
		// NULL = all linked tenants.
		tenant_id: integer('tenant_id').references(() => tenants.id, { onDelete: 'set null' }),
		started_at: bigint('started_at', { mode: 'number' }).notNull(),
		finished_at: bigint('finished_at', { mode: 'number' }),
		// `running` | `ok` | `error`.
		state: text('state').notNull(),
		error: text('error'),
		counts: jsonb('counts'),
	},
	(table) => [
		index('sync_runs_provider_idx').on(table.provider, table.started_at),
		// `lastSyncedAt`: a provider's latest successful run.
		index('sync_runs_ok_idx')
			.on(table.provider, table.finished_at)
			.where(sql`${table.state} = 'ok'`),
		// `failInterruptedRuns`.
		index('sync_runs_running_idx')
			.on(table.state)
			.where(sql`${table.state} = 'running'`),
	],
)

// Microsoft 365: customer Entra tenants whose admin consented to the MSP's
// multi-tenant app. Graph cannot list them, so this table is what the sync
// fetches; consent is proven by reading `/organization` before a row is added.
export const m365_tenants = pgTable('m365_tenants', {
	ms_tenant_id: text('ms_tenant_id').primaryKey(),
	display_name: text('display_name'),
	default_domain: text('default_domain'),
	consented_at: bigint('consented_at', { mode: 'number' }).notNull(),
	last_ok_at: bigint('last_ok_at', { mode: 'number' }),
	last_error: text('last_error'),
})

// ---------------------------------------------------------------------------
// Changelog (NetBox-style): one row per create/update/delete of an
// inventory object, written by the service layer. `object_type` and
// `action` are service-enforced (`ChangeObjectTypeSchema`,
// `ChangeActionSchema`); `object_id` is polymorphic (no FK) and the
// snapshots outlive the object. `username` keeps the actor's name so the
// row stays readable after the user is deleted; both are empty/NULL for
// changes made without a signed-in user. `tenant_id` is the tenant the object
// belonged to (after the change, or before a delete) and decides which
// tenant-scoped users see the row; NULL for catalog data and cables spanning
// tenants. No FK: a tenant's own delete is recorded after the row is gone.
// ---------------------------------------------------------------------------

export const object_changes = pgTable(
	'object_changes',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		created_at: bigint('created_at', { mode: 'number' }).notNull(),
		user_id: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
		username: text('username').notNull(),
		action: text('action').notNull(),
		object_type: text('object_type').notNull(),
		object_id: integer('object_id').notNull(),
		object_repr: text('object_repr').notNull(),
		tenant_id: integer('tenant_id'),
		prechange_data: jsonb('prechange_data'),
		postchange_data: jsonb('postchange_data'),
	},
	(table) => [
		index('object_changes_created_at_id_idx').on(table.created_at, table.id),
		index('object_changes_object_idx').on(table.object_type, table.object_id),
		index('object_changes_tenant_created_at_id_idx').on(
			table.tenant_id,
			table.created_at,
			table.id,
		),
		// `ON DELETE SET NULL` on user delete.
		index('object_changes_user_id_idx')
			.on(table.user_id)
			.where(sql`${table.user_id} IS NOT NULL`),
		trigramIndex('object_changes_object_repr_trgm_idx', table.object_repr),
		trigramIndex('object_changes_username_trgm_idx', table.username),
	],
)

/**
 * Shape of the saved-list tables, shared by all users: one row per table
 * (`table_key` is the client's table key, e.g. `devices`) whose `items` holds
 * the whole ordered list, replaced on every save.
 */
// Drizzle infers the table type from the columns
export function savedListTable<T>(name: string) {
	return pgTable(name, {
		table_key: text('table_key').primaryKey(),
		items: jsonb('items')
			.$type<T[]>()
			.notNull()
			.default(sql`'[]'::jsonb`),
		updated_at: bigint('updated_at', { mode: 'number' }).notNull(),
	})
}

// Saved FilterTable filters.
export const saved_filters = savedListTable<SavedFilterJson>('saved_filters')

// Saved DataTable column layouts.
export const saved_layouts = savedListTable<SavedLayoutJson>('saved_layouts')

// ---------------------------------------------------------------------------
// Calendar sync (TANSS appointments → Outlook via Microsoft Graph).
// `calendar_sync_config` holds one row (id 1). `calendar_sync_items` is the
// sync state and the source of truth for which Outlook event belongs to
// which TANSS appointment; `item_key` is the support id, or
// `<support id>@<start>` when TANSS expands a recurring appointment into
// several entries with the same id. `mailbox_upn` is the mailbox the event
// was written to, so a changed or removed mapping can still clean it up.
// ---------------------------------------------------------------------------

export const calendar_sync_config = pgTable('calendar_sync_config', {
	id: integer('id').primaryKey().default(1),
	ms_tenant_id: text('ms_tenant_id').notNull(),
	client_id: text('client_id').notNull(),
	// `v1.<iv>.<ciphertext+tag>` (base64) of `{ client_secret }`.
	secret: text('secret').notNull(),
	enabled: boolean('enabled').notNull().default(false),
	interval_minutes: integer('interval_minutes').notNull().default(5),
	last_error: text('last_error'),
	created_at: bigint('created_at', { mode: 'number' }).notNull(),
	updated_at: bigint('updated_at', { mode: 'number' }).notNull(),
})

export const calendar_sync_mappings = pgTable('calendar_sync_mappings', {
	id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
	tanss_employee_id: integer('tanss_employee_id').notNull().unique(),
	mailbox_upn: text('mailbox_upn').notNull(),
	enabled: boolean('enabled').notNull().default(true),
	created_by: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
	created_at: bigint('created_at', { mode: 'number' }).notNull(),
})

export const calendar_sync_items = pgTable(
	'calendar_sync_items',
	{
		item_key: text('item_key').primaryKey(),
		tanss_support_id: integer('tanss_support_id').notNull(),
		tanss_employee_id: integer('tanss_employee_id').notNull(),
		mailbox_upn: text('mailbox_upn').notNull(),
		graph_event_id: text('graph_event_id').notNull(),
		hash: text('hash').notNull(),
		start_at: bigint('start_at', { mode: 'number' }).notNull(),
		synced_at: bigint('synced_at', { mode: 'number' }).notNull(),
	},
	(table) => [index('calendar_sync_items_employee_idx').on(table.tanss_employee_id)],
)

export const calendar_sync_runs = pgTable(
	'calendar_sync_runs',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		started_at: bigint('started_at', { mode: 'number' }).notNull(),
		finished_at: bigint('finished_at', { mode: 'number' }),
		// `running` | `ok` | `error`.
		state: text('state').notNull(),
		error: text('error'),
		counts: jsonb('counts'),
	},
	(table) => [index('calendar_sync_runs_started_at_idx').on(table.started_at)],
)

// ---------------------------------------------------------------------------
// Global settings: one row (id 1), edited by `settings.manage` holders on
// /global-settings. A null column falls back to its default.
// ---------------------------------------------------------------------------

export const global_settings = pgTable('global_settings', {
	id: integer('id').primaryKey().default(1),
	// Default OpenCode Zen model; null = none chosen, the AI is not offered.
	ai_model: text('ai_model'),
	// Default variant (reasoning effort); null = the model's default.
	ai_variant: text('ai_variant'),
	// Model and variant pairs users may pick instead of the defaults; empty = no choice.
	ai_choices: jsonb('ai_choices')
		.$type<AiChoiceJson[]>()
		.notNull()
		.default(sql`'[]'::jsonb`),
	// When the billing period ends: a day of month ("1"–"28") or "last_friday";
	// null = the last day of the month.
	billing_cutoff: text('billing_cutoff'),
	// The MSP logo: an attachment without owner; null = none uploaded.
	logo_attachment_id: integer('logo_attachment_id').references(() => attachments.id, {
		onDelete: 'set null',
	}),
	// Counter the next free device ID is searched from; null = `DEVICE_ID_START`.
	// Assigning an ID at or above it moves it past that ID.
	next_device_id: integer('next_device_id'),
	updated_at: bigint('updated_at', { mode: 'number' }).notNull(),
})

// ---------------------------------------------------------------------------
// Billing (`billing.manage`): monthly lot counts of the managed bundles.
// `billing_periods` holds one row per stored snapshot; its counts and the
// objects behind them go with it (cascade). Tenant, bundle and service level
// are copied by id and name without FKs, so a snapshot outlives renames and
// deletes like the changelog does.
// ---------------------------------------------------------------------------

export const billing_periods = pgTable('billing_periods', {
	// `YYYY-MM`.
	period: text('period').primaryKey(),
	// `draft` | `final` (service-enforced).
	state: text('state').notNull().default('draft'),
	cutoff_at: bigint('cutoff_at', { mode: 'number' }).notNull(),
	taken_at: bigint('taken_at', { mode: 'number' }).notNull(),
	// NULL = taken automatically.
	taken_by: text('taken_by'),
	finalized_at: bigint('finalized_at', { mode: 'number' }),
	finalized_by: text('finalized_by'),
	// Bundles as column groups (`BillingBundleJson[]` without the ids'
	// current names) and the findings that were not billed.
	bundles: jsonb('bundles')
		.$type<{ id: number; name: string; metrics: BillingLineMetricConfig[] }[]>()
		.notNull()
		.default(sql`'[]'::jsonb`),
	exceptions: jsonb('exceptions')
		.$type<BillingExceptionJson[]>()
		.notNull()
		.default(sql`'[]'::jsonb`),
})

export const billing_counts = pgTable(
	'billing_counts',
	{
		period: text('period')
			.notNull()
			.references(() => billing_periods.period, { onDelete: 'cascade' }),
		tenant_id: integer('tenant_id').notNull(),
		tenant_name: text('tenant_name').notNull(),
		customer_number: text('customer_number'),
		bundle_id: integer('bundle_id').notNull(),
		bundle_name: text('bundle_name').notNull(),
		service_level_name: text('service_level_name').notNull(),
		metric: text('metric').notNull(),
		// Custom name of a `presence` line (a rule group's flat rate); empty
		// for the metric's own line.
		line_name: text('line_name').notNull().default(''),
		// Objects counted, or GB for `storage`.
		quantity: integer('quantity').notNull(),
		lots: integer('lots').notNull(),
		// Legacy: a typed-in `storage` value carried over from an earlier period.
		carried: boolean('carried').notNull().default(false),
	},
	(table) => [
		primaryKey({
			columns: [
				table.period,
				table.tenant_id,
				table.bundle_id,
				table.metric,
				table.line_name,
			],
		}),
	],
)

export const billing_items = pgTable(
	'billing_items',
	{
		period: text('period')
			.notNull()
			.references(() => billing_periods.period, { onDelete: 'cascade' }),
		tenant_id: integer('tenant_id').notNull(),
		bundle_id: integer('bundle_id').notNull(),
		metric: text('metric').notNull(),
		// As `billing_counts.line_name`.
		line_name: text('line_name').notNull().default(''),
		// `BILLING_ITEM_TYPES`; `item_id` is the conex id, or the external id
		// of an M365 user.
		item_type: text('item_type').notNull(),
		item_id: text('item_id').notNull(),
		// Device / VM the item links to (the device of a port).
		ref_id: integer('ref_id'),
		item_repr: text('item_repr').notNull(),
		detail: text('detail'),
	},
	(table) => [
		primaryKey({
			columns: [
				table.period,
				table.tenant_id,
				table.bundle_id,
				table.metric,
				table.line_name,
				table.item_type,
				table.item_id,
			],
		}),
	],
)

// ---------------------------------------------------------------------------
// Notifications: results of background actions for someone to verify
// (`db/notifications.ts`). Shared, not per user: whoever holds `permission`
// and has `tenant_id` in scope sees one (NULL tenant: global users only, as
// everywhere). `kind` is service-enforced (`NotificationKindSchema`);
// `subjects` name the objects as they were, so the row outlives them.
// ---------------------------------------------------------------------------

export const notifications = pgTable(
	'notifications',
	{
		id: integer('id').primaryKey().generatedByDefaultAsIdentity(),
		created_at: bigint('created_at', { mode: 'number' }).notNull(),
		kind: text('kind').notNull(),
		// Integration that acted; NULL for conex's own tasks.
		provider: text('provider'),
		tenant_id: integer('tenant_id').references(() => tenants.id, { onDelete: 'cascade' }),
		permission: text('permission').notNull(),
		params: jsonb('params').$type<Record<string, string | number>>().notNull(),
		subjects: jsonb('subjects').$type<NotificationSubjectJson[]>().notNull(),
		// Proposed field changes (`change_proposed`); empty for other kinds.
		changes: jsonb('changes').$type<NotificationChangeJson[]>().notNull().default([]),
		// `open` | `done`.
		state: text('state').notNull().default('open'),
		resolved_at: bigint('resolved_at', { mode: 'number' }),
		resolved_by_id: integer('resolved_by_id').references(() => users.id, {
			onDelete: 'set null',
		}),
		// Kept so the row stays readable after the user is deleted.
		resolved_by: text('resolved_by'),
	},
	(table) => [
		index('notifications_state_created_at_idx').on(table.state, table.created_at, table.id),
		index('notifications_tenant_idx').on(table.tenant_id),
		index('notifications_resolved_by_id_idx')
			.on(table.resolved_by_id)
			.where(sql`${table.resolved_by_id} IS NOT NULL`),
	],
)
