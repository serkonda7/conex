/**
 * Runtime contracts for everything a client may send to the API.
 *
 * The TypeScript types are derived from these schemas instead of being written
 * by hand, so the runtime check and the compile-time type cannot drift apart.
 *
 * P0 placeholder: only auth + shared list contracts exist. Domain schemas
 * (tenants, sites, racks, devices, cables) are added in P1-P5.
 */

import * as v from 'valibot'
import {
	CalendarDateSchema,
	DeviceHeightSchema,
	DeviceTypeDescriptionSchema,
	InterfaceKindSchema,
	looseBoolean,
	NameSchema,
	type PoeType,
	PortPositionsSchema,
	type PortSide,
	PortSideSchema,
	StubFieldEntries as PortStubFieldEntries,
	StubCountSchema,
	StubDigitsSchema,
	StubPowerEntries,
	StubStartSchema,
	trimStubPrefix,
	WebsiteSchema,
} from './device_type'
import {
	DOCUMENT_DATA_BLOCKS,
	DOCUMENT_SECTION_HELP_MAX_LENGTH,
	DOCUMENT_TEMPLATE_MAX_SECTIONS,
	DOCUMENT_TEXT_MAX_LENGTH,
	DOCUMENT_TEXT_MODES,
	type DocumentTemplateSection,
	objectKinds,
	SECTION_KEY_PATTERN,
	TemplateDocOptionsSchema,
} from './documents'
import { formatIp, normalizeCidr, parseIp } from './ipam'
import {
	type BackupReport,
	LIST_FIELD_REFS,
	type ModuleData,
	ModuleKeySchema,
	type ModuleTarget,
	SUMMABLE_FIELD_REFS,
} from './modules'
import {
	hasValidIpConfig,
	hasValidIpPatch,
	IP_CONFIG_MESSAGE,
	IpAddressListSchema,
	type IpMode,
	IpModeSchema,
	MacSchema,
} from './network'

export * from './device_type'
export * from './ipam'
export * from './modules'
export * from './network'

// Username identity for local auth. Stored lowercase (see
// `normalizeLogin` in `shared/src/login.ts`); 1-254 chars of letters, digits, dot,
// dash, underscore, plus or `@` (accounts of employees sign in with their
// primary mail address), unambiguous in logs.
export const UsernameSchema = v.pipe(
	v.string(),
	v.trim(),
	v.minLength(1),
	v.maxLength(254),
	v.regex(/^[A-Za-z0-9_.+@-]+$/, 'Must be letters, digits, dot, dash, underscore, plus, or @'),
)

// Local-login credentials. strictObject so unknown keys fail loudly instead
// of being stripped; the route validator reports them through the shared
// onValidationError hook.
export const LoginSchema = v.strictObject({
	username: UsernameSchema,
	password: v.pipe(v.string(), v.minLength(1), v.maxLength(1024)),
})

export type Login = v.InferOutput<typeof LoginSchema>

// First-run admin provisioning. Same username/password contract as login
// (no minimum password length).
export const SetupSchema = v.strictObject({
	username: UsernameSchema,
	password: v.pipe(v.string(), v.minLength(1), v.maxLength(1024)),
})

export type Setup = v.InferOutput<typeof SetupSchema>

// Self-service password change: the current password re-authenticates the
// session owner before the new one is stored.
export const PasswordChangeSchema = v.strictObject({
	current_password: v.pipe(v.string(), v.minLength(1), v.maxLength(1024)),
	new_password: v.pipe(v.string(), v.minLength(1), v.maxLength(1024)),
})

export type PasswordChange = v.InferOutput<typeof PasswordChangeSchema>

/** `POST /auth/passkeys/options`: the current password re-authenticates the session owner. */
export const PasskeyOptionsSchema = v.strictObject({
	current_password: v.pipe(v.string(), v.minLength(1), v.maxLength(1024)),
})

// Browser answers to a WebAuthn ceremony (`RegistrationResponseJSON` and
// `AuthenticationResponseJSON`). Only the shape is checked here, SimpleWebAuthn
// verifies the content; fields the server does not need are dropped.
const Base64UrlSchema = v.pipe(
	v.string(),
	v.minLength(1),
	v.maxLength(65_536),
	v.regex(/^[A-Za-z0-9_-]+$/, 'Must be base64url'),
)

/** `POST /auth/passkeys`: the created credential and the name to list it under. */
export const PasskeyCreateSchema = v.strictObject({
	name: NameSchema,
	response: v.object({
		id: Base64UrlSchema,
		rawId: Base64UrlSchema,
		type: v.literal('public-key'),
		clientExtensionResults: v.optional(v.object({}), {}),
		response: v.object({
			clientDataJSON: Base64UrlSchema,
			attestationObject: Base64UrlSchema,
			transports: v.optional(
				v.pipe(v.array(v.pipe(v.string(), v.maxLength(50))), v.maxLength(10)),
				[],
			),
		}),
	}),
})

export type PasskeyCreate = v.InferOutput<typeof PasskeyCreateSchema>

/** `POST /auth/passkey-login`: the signed sign-in challenge. */
export const PasskeyLoginSchema = v.strictObject({
	response: v.object({
		id: Base64UrlSchema,
		rawId: Base64UrlSchema,
		type: v.literal('public-key'),
		clientExtensionResults: v.optional(v.object({}), {}),
		response: v.object({
			clientDataJSON: Base64UrlSchema,
			authenticatorData: Base64UrlSchema,
			signature: Base64UrlSchema,
		}),
	}),
})

export type PasskeyLogin = v.InferOutput<typeof PasskeyLoginSchema>

/** One of the signed-in user's passkeys (`GET /auth/passkeys`). */
export interface PasskeyJson {
	id: number
	name: string
	/** Unix seconds. */
	created_at: number
	/** Unix seconds; null = never used to sign in. */
	last_used_at: number | null
}

// Shared list-query contract (?search=&page=&limit=) used by every P1+
// list endpoint. Defaults keep callers from re-declaring pagination math.

/** Page-size options offered by list tables and the maximum allowed `limit`. */
export const PAGE_SIZES = [25, 50, 100, 200]
export const DEFAULT_PAGE_SIZE = 50
export const MAX_PAGE_SIZE = 200

export const ListQuerySchema = v.strictObject({
	search: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(200)), ''),
	page: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1)), 1),
	limit: v.optional(
		v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(MAX_PAGE_SIZE)),
		DEFAULT_PAGE_SIZE,
	),
})

export type ListQuery = v.InferOutput<typeof ListQuerySchema>

// ---------------------------------------------------------------------------
// P1: tenants / sites / locations
// ---------------------------------------------------------------------------

export const DescriptionSchema = v.optional(
	v.pipe(v.string(), v.trim(), v.maxLength(500)),
	undefined,
)

/** Nullable description: accepts a missing key, null, or up to 500 characters. */
const NullableDescriptionSchema = v.optional(
	v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(500))),
	undefined,
)

export const CommentsSchema = v.optional(v.pipe(v.string(), v.trim(), v.maxLength(2000)), undefined)

/**
 * Entity id: a positive integer. Accepts a JSON number or the numeric string
 * forms that route params and query strings arrive as, and coerces to number
 * so the server always works with integer ids.
 */
export const IdSchema = v.pipe(
	v.union([v.string(), v.number()]),
	v.transform((raw) => (typeof raw === 'number' ? raw : Number(raw.trim()))),
	v.number('Id must be an integer'),
	v.integer('Id must be an integer'),
	v.minValue(1, 'Id must be a positive integer'),
)

/** Nullable FK field: accepts a missing key, null, or an id. */
const NullableIdSchema = v.optional(v.nullable(IdSchema), undefined)

/** Maximum nesting depth of the location tree (root counts as depth 1). */
export const MAX_LOCATION_DEPTH = 5

/** Optional short contact field (title, email, phone numbers). */
const ContactFieldSchema = v.pipe(v.string(), v.trim(), v.maxLength(200))

const EmailSchema = v.pipe(
	v.string(),
	v.trim(),
	v.maxLength(200),
	v.email('Must be an email address'),
)

/** Salutation of an employee (`mr` = Herr, `ms` = Frau). */
export const EMPLOYEE_SALUTATIONS = ['mr', 'ms'] as const

export const EmployeeSalutationSchema = v.picklist(EMPLOYEE_SALUTATIONS)

export type EmployeeSalutation = v.InferOutput<typeof EmployeeSalutationSchema>

/** Whether an employee's mail address or phone number is for work or private use. */
export const CONTACT_SCOPES = ['work', 'private'] as const

export const ContactScopeSchema = v.picklist(CONTACT_SCOPES)

export type ContactScope = v.InferOutput<typeof ContactScopeSchema>

/** Kind of an employee phone number; `extension` is a direct-dial extension (Durchwahl). */
export const PHONE_TYPES = ['phone', 'mobile', 'extension'] as const

export const PhoneTypeSchema = v.picklist(PHONE_TYPES)

export type PhoneType = v.InferOutput<typeof PhoneTypeSchema>

/** One mail address of an employee; the first one in the list is the primary address. */
export const EmployeeEmailSchema = v.strictObject({
	address: EmailSchema,
	scope: ContactScopeSchema,
})

export const EmployeePhoneSchema = v.strictObject({
	number: v.pipe(ContactFieldSchema, v.minLength(1)),
	type: PhoneTypeSchema,
	scope: ContactScopeSchema,
})

/**
 * Company-wide mail address / phone number of a tenant (main contact). No
 * work/private scope; the first mail address is the primary one, and its
 * domain is the company mail domain.
 */
export const TenantEmailSchema = v.strictObject({ address: EmailSchema })

export const TenantPhoneSchema = v.strictObject({
	number: v.pipe(ContactFieldSchema, v.minLength(1)),
	type: PhoneTypeSchema,
})

export type EmployeeEmail = v.InferOutput<typeof EmployeeEmailSchema>
export type EmployeePhone = v.InferOutput<typeof EmployeePhoneSchema>
export type TenantEmail = v.InferOutput<typeof TenantEmailSchema>
export type TenantPhone = v.InferOutput<typeof TenantPhoneSchema>

const EmployeeEmailsSchema = v.pipe(v.array(EmployeeEmailSchema), v.maxLength(20))
const EmployeePhonesSchema = v.pipe(v.array(EmployeePhoneSchema), v.maxLength(20))
const TenantEmailsSchema = v.pipe(v.array(TenantEmailSchema), v.maxLength(20))
const TenantPhonesSchema = v.pipe(v.array(TenantPhoneSchema), v.maxLength(20))

/** Primary mail address: the first one in the list. */
export function primaryEmail(emails: readonly TenantEmail[]): string | null {
	return emails[0]?.address ?? null
}

/** First phone number of `type`, the primary one of that kind. */
export function primaryPhone(phones: readonly TenantPhone[], type: PhoneType): string | null {
	return phones.find((p) => p.type === type)?.number ?? null
}

/** Company mail domain of a tenant: the domain of its primary mail address. */
export function emailDomain(emails: readonly TenantEmail[]): string | null {
	const address = primaryEmail(emails)
	const at = address?.lastIndexOf('@') ?? -1
	return address && at >= 0 ? address.slice(at + 1) : null
}

/**
 * Completes an address typed without a domain (`max.mustermann` or
 * `max.mustermann@`) with `domain`; other input is returned unchanged.
 */
export function withEmailDomain(address: string, domain: string | null): string {
	const trimmed = address.trim()
	const at = trimmed.indexOf('@')
	const local = at >= 0 ? trimmed.slice(0, at) : trimmed
	if (domain === null || local === '' || (at >= 0 && at < trimmed.length - 1)) {
		return address
	}
	return `${local}@${domain}`
}

/** Member tenants of a group, without duplicates. */
const TenantGroupTenantIdsSchema = v.pipe(
	v.array(IdSchema),
	v.maxLength(1000),
	v.check((ids) => new Set(ids).size === ids.length, 'Tenants must be unique'),
)

/** Tenant groups are flat: a named bundle of tenants, no parent. */
export const TenantGroupCreateSchema = v.strictObject({
	name: NameSchema,
	description: DescriptionSchema,
	comments: CommentsSchema,
	/** Tenants moved into the new group (out of their previous one). */
	tenant_ids: v.optional(TenantGroupTenantIdsSchema, undefined),
})

export const TenantGroupUpdateSchema = v.strictObject({
	name: v.optional(NameSchema, undefined),
	description: NullableDescriptionSchema,
	comments: v.optional(v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(2000))), undefined),
	/** Replaces the member tenants; tenants left out lose their group. Omitted keeps them. */
	tenant_ids: v.optional(TenantGroupTenantIdsSchema, undefined),
})

/** Optional customer number: free text, unique when set. */
export const CustomerNumberSchema = v.optional(
	v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(100))),
	undefined,
)

/** Device ID: six digits (`000001`–`999999`), stored without and shown with a space (`123 456`). */
export const DEVICE_ID_PATTERN = /^(?!0{6})\d{6}$/

/** Device ID with any spaces removed; empty is null. */
const DeviceIdValueSchema = v.pipe(
	v.string(),
	v.transform((raw: string): string | null => raw.replace(/\s/g, '') || null),
	v.nullable(v.pipe(v.string(), v.regex(DEVICE_ID_PATTERN, 'Device ID must be 6 digits'))),
)

/** Optional device ID, unique when set. */
export const DeviceIdSchema = v.optional(v.nullable(DeviceIdValueSchema), undefined)

/** `123456` as `123 456`; other values unchanged. */
export function formatDeviceId(id: string): string {
	return /^\d{6}$/.test(id) ? `${id.slice(0, 3)} ${id.slice(3)}` : id
}

/** `GET /devices/next-device-id`: the lowest free device ID from the counter on. */
export interface NextDeviceIdJson {
	device_id: string
}

/** Link target of a website: bare hosts get `https://`. */
export function websiteUrl(website: string): string {
	return /^https?:\/\//i.test(website) ? website : `https://${website}`
}

/** A contracted managed bundle and the SLA it comes with. */
export const TenantBundleSchema = v.strictObject({
	managed_bundle_id: IdSchema,
	service_level_id: IdSchema,
})

export type TenantBundle = v.InferOutput<typeof TenantBundleSchema>

/** Contracted bundles of a tenant: at most one SLA per bundle. */
const TenantBundlesSchema = v.pipe(
	v.array(TenantBundleSchema),
	v.check(
		(bundles) => new Set(bundles.map((b) => b.managed_bundle_id)).size === bundles.length,
		'Each bundle may be contracted only once',
	),
)

/** A stored bundle contract with its names, as returned by the API. */
export interface TenantBundleJson {
	managed_bundle_id: number
	managed_bundle_name: string
	service_level_id: number
	service_level_name: string
}

export const TenantCreateSchema = v.strictObject({
	name: NameSchema,
	tenant_group_id: NullableIdSchema,
	customer_number: CustomerNumberSchema,
	website: v.optional(WebsiteSchema, undefined),
	emails: v.optional(TenantEmailsSchema, []),
	phones: v.optional(TenantPhonesSchema, []),
	bundles: v.optional(TenantBundlesSchema, []),
	/** Employees of the tenant: only members through a whole-group employee exist yet. */
	/** Not billed: objects without a contract raise no billing finding. */
	billing_ignored: v.optional(v.boolean(), false),
	comments: CommentsSchema,
})

export const TenantUpdateSchema = v.strictObject({
	name: v.optional(NameSchema, undefined),
	tenant_group_id: NullableIdSchema,
	customer_number: v.optional(
		v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(100))),
		undefined,
	),
	website: v.optional(v.nullable(WebsiteSchema), undefined),
	emails: v.optional(TenantEmailsSchema, undefined),
	phones: v.optional(TenantPhonesSchema, undefined),
	/** Replaces the stored contracts when present. */
	bundles: v.optional(TenantBundlesSchema, undefined),
	billing_ignored: v.optional(v.boolean(), undefined),
	comments: v.optional(v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(2000))), undefined),
})

const StreetSchema = v.pipe(v.string(), v.trim(), v.maxLength(200))
const PostcodeSchema = v.pipe(v.string(), v.trim(), v.maxLength(20))
const CitySchema = v.pipe(v.string(), v.trim(), v.maxLength(100))

export const SiteCommentsSchema = v.optional(
	v.pipe(v.string(), v.trim(), v.maxLength(2000)),
	undefined,
)

export const SiteCreateSchema = v.strictObject({
	name: NameSchema,
	// Required; omitted only by users limited to a single tenant (server fills it).
	tenant_id: v.optional(IdSchema, undefined),
	site_group_id: NullableIdSchema,
	description: DescriptionSchema,
	comments: SiteCommentsSchema,
	physical_street: v.optional(StreetSchema, undefined),
	physical_postcode: v.optional(PostcodeSchema, undefined),
	physical_city: v.optional(CitySchema, undefined),
	shipping_street: v.optional(StreetSchema, undefined),
	shipping_postcode: v.optional(PostcodeSchema, undefined),
	shipping_city: v.optional(CitySchema, undefined),
})

export const SiteUpdateSchema = v.strictObject({
	name: v.optional(NameSchema, undefined),
	tenant_id: v.optional(IdSchema, undefined),
	site_group_id: NullableIdSchema,
	description: NullableDescriptionSchema,
	comments: v.optional(v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(2000))), undefined),
	physical_street: v.optional(v.nullable(StreetSchema), undefined),
	physical_postcode: v.optional(v.nullable(PostcodeSchema), undefined),
	physical_city: v.optional(v.nullable(CitySchema), undefined),
	shipping_street: v.optional(v.nullable(StreetSchema), undefined),
	shipping_postcode: v.optional(v.nullable(PostcodeSchema), undefined),
	shipping_city: v.optional(v.nullable(CitySchema), undefined),
})

/** Built-in location kinds; `other` covers anything not listed. */
export const LOCATION_TYPES = ['building', 'floor', 'room', 'desk', 'other'] as const

export const LocationTypeSchema = v.picklist(LOCATION_TYPES)

export type LocationType = v.InferOutput<typeof LocationTypeSchema>

/** Location kinds that get their own floor plan; rooms and desks are drawn on their floor's. */
export function locationHasFloorplan(type: LocationType): boolean {
	return type !== 'room' && type !== 'desk'
}

/** Lowest and highest storey of a building: basements below 0, the ground floor 0. */
export const MIN_FLOOR_LEVEL = -20
export const MAX_FLOOR_LEVEL = 200

/**
 * Storey of a location in its building (its parent, or the site for a
 * top-level floor), which orders the stacked floor plans; `null` when the
 * location is not stacked with the other floors.
 */
const FloorLevelSchema = v.nullable(
	v.pipe(
		v.number('Storey must be a number'),
		v.integer('Storey must be a whole number'),
		v.minValue(MIN_FLOOR_LEVEL, `Storeys go down to ${MIN_FLOOR_LEVEL}`),
		v.maxValue(MAX_FLOOR_LEVEL, `Storeys go up to ${MAX_FLOOR_LEVEL}`),
	),
)

/** Employees at a desk, without duplicates; only desks have employees. */
const LocationEmployeeIdsSchema = v.pipe(
	v.array(IdSchema),
	v.maxLength(200),
	v.check((ids) => new Set(ids).size === ids.length, 'Employees must be unique'),
)

export const LocationCreateSchema = v.strictObject({
	name: NameSchema,
	type: v.optional(LocationTypeSchema, 'other'),
	site_id: IdSchema,
	parent_id: NullableIdSchema,
	level: v.optional(FloorLevelSchema, null),
	description: DescriptionSchema,
	employee_ids: v.optional(LocationEmployeeIdsSchema, undefined),
})

export const SiteGroupCreateSchema = v.strictObject({
	name: NameSchema,
	tenant_id: NullableIdSchema,
	description: DescriptionSchema,
	comments: CommentsSchema,
})

export const SiteGroupUpdateSchema = v.strictObject({
	name: v.optional(NameSchema, undefined),
	tenant_id: NullableIdSchema,
	description: NullableDescriptionSchema,
	comments: v.optional(v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(2000))), undefined),
})

export const LocationUpdateSchema = v.strictObject({
	name: v.optional(NameSchema, undefined),
	type: v.optional(LocationTypeSchema, undefined),
	// site_id is immutable after create: moving a subtree across sites
	// would silently re-parent every descendant.
	parent_id: NullableIdSchema,
	level: v.optional(FloorLevelSchema, undefined),
	description: NullableDescriptionSchema,
	/** Replaces the employees at the desk; omitted keeps them. */
	employee_ids: v.optional(LocationEmployeeIdsSchema, undefined),
})

/** Desks (locations of type `desk`) of an employee, without duplicates. */
const EmployeeDeskIdsSchema = v.pipe(
	v.array(IdSchema),
	v.maxLength(100),
	v.check((ids) => new Set(ids).size === ids.length, 'Desks must be unique'),
)

/** Tenants (of its own) the employee is a contact person of, without duplicates. */
const EmployeeContactTenantIdsSchema = v.pipe(
	v.array(IdSchema),
	v.maxLength(100),
	v.check((ids) => new Set(ids).size === ids.length, 'Contact tenants must be unique'),
)

/**
 * Employees belong to a home tenant (contact persons of customers; its mail
 * domain and main number apply); `whole_group` adds the other tenants of its group.
 */
export const EmployeeCreateSchema = v.strictObject({
	first_name: v.optional(NameSchema, undefined),
	last_name: NameSchema,
	salutation: v.optional(v.nullable(EmployeeSalutationSchema), undefined),
	tenant_id: IdSchema,
	whole_group: v.optional(v.boolean(), false),
	desk_ids: v.optional(EmployeeDeskIdsSchema, []),
	contact_tenant_ids: v.optional(EmployeeContactTenantIdsSchema, []),
	title: v.optional(ContactFieldSchema, undefined),
	emails: v.optional(EmployeeEmailsSchema, []),
	phones: v.optional(EmployeePhonesSchema, []),
	active: v.optional(v.boolean(), true),
	description: DescriptionSchema,
	comments: CommentsSchema,
})

export const EmployeeUpdateSchema = v.strictObject({
	first_name: v.optional(v.nullable(NameSchema), undefined),
	last_name: v.optional(NameSchema, undefined),
	salutation: v.optional(v.nullable(EmployeeSalutationSchema), undefined),
	tenant_id: v.optional(IdSchema, undefined),
	whole_group: v.optional(v.boolean(), undefined),
	/** Replaces the desks; omitted keeps them. */
	desk_ids: v.optional(EmployeeDeskIdsSchema, undefined),
	/** Replaces the contact tenants; omitted keeps them. */
	contact_tenant_ids: v.optional(EmployeeContactTenantIdsSchema, undefined),
	title: v.optional(v.nullable(ContactFieldSchema), undefined),
	emails: v.optional(EmployeeEmailsSchema, undefined),
	phones: v.optional(EmployeePhonesSchema, undefined),
	active: v.optional(v.boolean(), undefined),
	description: NullableDescriptionSchema,
	comments: v.optional(v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(2000))), undefined),
})

/**
 * Active employee as published by `/directory/contacts` for telephony. Phone
 * numbers are normalized (`normalizePhone`) and spread over fixed slots;
 * further numbers are left out.
 */
export interface DirectoryContact {
	id: number
	customer_number: string | null
	company: string
	first_name: string | null
	last_name: string
	name: string
	title: string | null
	email: string | null
	phone_business: string | null
	phone_business2: string | null
	phone_home: string | null
	phone_home2: string | null
	phone_mobile: string | null
	phone_mobile2: string | null
	phone_mobile_home: string | null
	phone_mobile_home2: string | null
}

export type EmployeeCreate = v.InferOutput<typeof EmployeeCreateSchema>
export type EmployeeUpdate = v.InferOutput<typeof EmployeeUpdateSchema>
export type TenantGroupCreate = v.InferOutput<typeof TenantGroupCreateSchema>
export type TenantGroupUpdate = v.InferOutput<typeof TenantGroupUpdateSchema>
export type TenantCreate = v.InferOutput<typeof TenantCreateSchema>
export type TenantUpdate = v.InferOutput<typeof TenantUpdateSchema>
export type SiteCreate = v.InferOutput<typeof SiteCreateSchema>
export type SiteUpdate = v.InferOutput<typeof SiteUpdateSchema>
export type LocationCreate = v.InferOutput<typeof LocationCreateSchema>
export type LocationUpdate = v.InferOutput<typeof LocationUpdateSchema>
export type SiteGroupCreate = v.InferOutput<typeof SiteGroupCreateSchema>
export type SiteGroupUpdate = v.InferOutput<typeof SiteGroupUpdateSchema>

// Query-string contracts. Query values always arrive as strings, so page/limit
// coerce through Number instead of demanding JSON numbers like ListQuerySchema.
// Valibot schema inference must stay unannotated
function coercedInt(min: number, max: number, fallback: number) {
	return v.optional(
		v.pipe(
			v.union([v.string(), v.number()]),
			v.transform((raw) => (typeof raw === 'number' ? raw : Number(raw))),
			v.number(),
			v.integer(),
			v.minValue(min),
			v.maxValue(max),
		),
		fallback,
	)
}

const CoercedPageSchema = coercedInt(1, Number.MAX_SAFE_INTEGER, 1)

const CoercedLimitSchema = coercedInt(1, 200, 50)

// Entries are spread into v.object schemas — an annotation would erase the per-field inference the query types depend on
const ListQueryEntries = {
	search: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(200)), ''),
	page: CoercedPageSchema,
	limit: CoercedLimitSchema,
}

const OptionalIdEntry = v.optional(IdSchema, undefined)

/**
 * Multi-select filter value: one or several items as a scalar, a
 * comma-separated string (`1,2`) or a repeated query key.
 */
const CsvListSchema = v.pipe(
	v.union([v.string(), v.number(), v.array(v.union([v.string(), v.number()]))]),
	v.transform((raw): (string | number)[] =>
		(Array.isArray(raw) ? raw : [raw])
			.flatMap((item): (string | number)[] =>
				typeof item === 'string' ? item.split(',') : [item],
			)
			.map((item) => (typeof item === 'string' ? item.trim() : item))
			.filter((item) => item !== ''),
	),
)

const emptyAsUndefined = <T>(list: T[]): T[] | undefined => (list.length > 0 ? list : undefined)

const OptionalIdListEntry = v.optional(
	v.pipe(CsvListSchema, v.array(IdSchema), v.transform(emptyAsUndefined)),
	undefined,
)

export const TenantGroupListQuerySchema = v.object({
	...ListQueryEntries,
	sort: v.optional(v.picklist(['name', 'description', 'tenants']), 'name'),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})

/** Top-bar choices, without list counts or contact details. */
export interface TenantContextJson {
	tenants: { id: number; name: string; tenant_group_id: number | null }[]
	groups: { id: number; name: string }[]
}

export const TenantListQuerySchema = v.object({
	...ListQueryEntries,
	/** Only tenants of these tenant groups. */
	group: OptionalIdListEntry,
	sort: v.optional(
		v.picklist(['name', 'customer_number', 'group', 'sites', 'racks', 'devices']),
		'name',
	),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})

export const SiteListQuerySchema = v.object({
	...ListQueryEntries,
	tenant: OptionalIdEntry,
	tenant_group: OptionalIdEntry,
	/** Only sites of these site groups. */
	group: OptionalIdListEntry,
	/** Only sites with (`true`) or without (`false`) their own floor plan. */
	has_floorplan: v.optional(looseBoolean(false), undefined),
	sort: v.optional(v.picklist(['name', 'description', 'tenant', 'group']), 'name'),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})

export const SiteGroupListQuerySchema = v.object({
	...ListQueryEntries,
	tenant: OptionalIdEntry,
	tenant_group: OptionalIdEntry,
	sort: v.optional(v.picklist(['name', 'description', 'tenant']), 'name'),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})

export const LocationListQuerySchema = v.object({
	...ListQueryEntries,
	site: OptionalIdListEntry,
	tenant: OptionalIdEntry,
	tenant_group: OptionalIdEntry,
	parent: OptionalIdEntry,
	type: v.optional(
		v.pipe(CsvListSchema, v.array(LocationTypeSchema), v.transform(emptyAsUndefined)),
		undefined,
	),
	/**
	 * Types whose localized label matches `search`; their locations are search
	 * hits too. The server does not know the UI language.
	 */
	search_type: v.optional(
		v.pipe(CsvListSchema, v.array(LocationTypeSchema), v.transform(emptyAsUndefined)),
		undefined,
	),
	/** Only locations with (`true`) or without (`false`) their own floor plan. */
	has_floorplan: v.optional(looseBoolean(false), undefined),
	sort: v.optional(v.picklist(['name', 'description', 'type', 'site', 'tenant']), 'name'),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})

export const EmployeeListQuerySchema = v.object({
	...ListQueryEntries,
	tenant: OptionalIdEntry,
	tenant_group: OptionalIdEntry,
	/** `true` / `false` narrows to active / inactive employees. */
	active: v.optional(v.picklist(['true', 'false']), undefined),
	sort: v.optional(
		v.picklist([
			'name',
			'first_name',
			'last_name',
			'salutation',
			'title',
			'email',
			'status',
			'description',
		]),
		'last_name',
	),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})

export type EmployeeListQuery = v.InferOutput<typeof EmployeeListQuerySchema>

export const EntityParamsSchema = v.object({ id: IdSchema })
export const DeviceIdParamsSchema = v.object({
	device_id: v.pipe(v.string(), v.regex(DEVICE_ID_PATTERN)),
})
export const TerraUploadSchema = v.object({
	file: v.pipe(v.file(), v.maxSize(5 * 1024 * 1024, 'CSV exceeds 5 MB')),
	/** The file's `lastModified` in milliseconds. */
	modified: v.pipe(v.string(), v.regex(/^\d{1,15}$/), v.transform(Number)),
})

export interface TerraTarget {
	kind: ModuleTarget
	id: number
	name: string
	tenant: string | null
	size_gb: number | null
	/** File modification and upload time (seconds) of the stored report. */
	file_modified: number | null
	uploaded_at: number | null
}

/** Current size and stored report times of a target's backup module. */
export function backupState(
	data: ModuleData | undefined,
): Pick<TerraTarget, 'size_gb' | 'file_modified' | 'uploaded_at'> {
	const size = data?.size_gb
	const report = data?.report
	const stored = typeof report === 'object' && !Array.isArray(report) ? report : null
	return {
		size_gb: typeof size === 'number' ? size : null,
		file_modified: stored?.file_modified ?? null,
		uploaded_at: stored?.uploaded_at ?? null,
	}
}

/** The most recently uploaded report stored on any device or VM (seconds). */
export interface TerraLastImport {
	uploaded_at: number
	file_modified: number | null
}

export interface TerraPreview {
	report: BackupReport
	size_gb: number | null
	matches: TerraTarget[]
}

/** A module of a device or VM (`/devices/:id/modules/:module`). */
export const ObjectModuleParamsSchema = v.object({ id: IdSchema, module: ModuleKeySchema })
/**
 * Body of attaching a module or changing its data: the field values. The
 * module's own schema (`moduleDataSchema`) checks them in the service.
 */
export const ObjectModuleDataSchema = v.record(v.string(), v.unknown())
/** `PUT` of one tenant text section: `/tenants/:id/document-texts/:template/:section`. */
export const DocumentTextParamsSchema = v.object({
	id: IdSchema,
	template: IdSchema,
	section: v.pipe(v.string(), v.regex(SECTION_KEY_PATTERN, 'Invalid section')),
})
export const DocumentTextListQuerySchema = v.object({ template: IdSchema })

const DocumentTemplateSectionSchema: v.GenericSchema<DocumentTemplateSection> = v.strictObject({
	key: v.pipe(v.string(), v.regex(SECTION_KEY_PATTERN, 'Invalid section key')),
	heading: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200)),
	level: v.picklist([1, 2]),
	text: v.picklist(DOCUMENT_TEXT_MODES),
	template: v.pipe(v.string(), v.maxLength(DOCUMENT_TEXT_MAX_LENGTH)),
	help: v.pipe(v.string(), v.trim(), v.maxLength(DOCUMENT_SECTION_HELP_MAX_LENGTH)),
	blocks: v.pipe(
		v.array(v.picklist(DOCUMENT_DATA_BLOCKS)),
		v.check((blocks) => new Set(blocks).size === blocks.length, 'A block is listed twice'),
	),
})

/** Sections of a template: unique keys, the first one a chapter. */
const DocumentTemplateSectionsSchema = v.pipe(
	v.array(DocumentTemplateSectionSchema),
	v.maxLength(DOCUMENT_TEMPLATE_MAX_SECTIONS),
	v.check(
		(sections) => new Set(sections.map((section) => section.key)).size === sections.length,
		'Section keys must be unique',
	),
	v.check(
		(sections) => sections[0] === undefined || sections[0].level === 1,
		'The first section must be a chapter',
	),
	v.check(
		(sections) => objectKinds(sections).length <= 1,
		'Blocks about racks, rooms and patch panels cannot be mixed',
	),
)

/** A customer document technicians define (`/document-templates`). */
export const DocumentTemplateCreateSchema = v.strictObject({
	name: NameSchema,
	description: DescriptionSchema,
	/** Title page with the customer, date and author. */
	cover: v.optional(v.boolean(), true),
	/** Table of contents of the chapters. */
	toc: v.optional(v.boolean(), true),
	/** Chapters numbered 1, 1.1, … in headings and contents. */
	numbered: v.optional(v.boolean(), true),
	/** Every chapter starts on a new page. */
	page_breaks: v.optional(v.boolean(), false),
	/** Landscape pages; portrait when drawings and tables do not fit side by side. */
	landscape: v.optional(v.boolean(), false),
	sections: v.optional(DocumentTemplateSectionsSchema, []),
})

export const DocumentTemplateUpdateSchema = v.strictObject({
	name: v.optional(NameSchema, undefined),
	description: NullableDescriptionSchema,
	cover: v.optional(v.boolean(), undefined),
	toc: v.optional(v.boolean(), undefined),
	numbered: v.optional(v.boolean(), undefined),
	page_breaks: v.optional(v.boolean(), undefined),
	landscape: v.optional(v.boolean(), undefined),
	sections: v.optional(DocumentTemplateSectionsSchema, undefined),
})

/**
 * Live preview of a document from unsaved work: a template as it is being
 * edited, or a stored one with a customer's edited texts by section key.
 */
export const DocumentPreviewSchema = v.strictObject({
	options: v.omit(TemplateDocOptionsSchema, ['template', 'chapters']),
	source: v.union([
		v.strictObject({ draft: DocumentTemplateCreateSchema }),
		v.strictObject({
			template: IdSchema,
			texts: v.record(
				v.pipe(v.string(), v.regex(SECTION_KEY_PATTERN, 'Invalid section key')),
				v.pipe(v.string(), v.maxLength(DOCUMENT_TEXT_MAX_LENGTH)),
			),
		}),
	]),
})
export type DocumentPreviewInput = v.InferInput<typeof DocumentPreviewSchema>
export type DocumentPreview = v.InferOutput<typeof DocumentPreviewSchema>

export type DocumentTemplateCreate = v.InferOutput<typeof DocumentTemplateCreateSchema>
export type DocumentTemplateUpdate = v.InferOutput<typeof DocumentTemplateUpdateSchema>

export const DocumentTemplateListQuerySchema = v.object({
	...ListQueryEntries,
	sort: v.optional(v.picklist(['name', 'description']), 'name'),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})
export type DocumentTemplateListQuery = v.InferOutput<typeof DocumentTemplateListQuerySchema>

export const DeviceIfaceParamsSchema = v.object({ id: IdSchema, ifaceId: IdSchema })
export const StubIdParamsSchema = v.object({ id: IdSchema, stubId: IdSchema })

export type TenantGroupListQuery = v.InferOutput<typeof TenantGroupListQuerySchema>
export type TenantListQuery = v.InferOutput<typeof TenantListQuerySchema>
export type SiteListQuery = v.InferOutput<typeof SiteListQuerySchema>
export type SiteGroupListQuery = v.InferOutput<typeof SiteGroupListQuerySchema>
export type LocationListQuery = v.InferOutput<typeof LocationListQuerySchema>

// ---------------------------------------------------------------------------
// P2: racks
// ---------------------------------------------------------------------------

/** Bottom-U position, 1-based. Upper bound is rack-dependent, checked in the service layer. */
export const PositionUSchema = v.pipe(v.number(), v.integer(), v.minValue(1))

export const RackCreateSchema = v.strictObject({
	name: NameSchema,
	site_id: IdSchema,
	location_id: NullableIdSchema,
	tenant_id: NullableIdSchema,
	rack_type_id: IdSchema,
	description: DescriptionSchema,
})

export const RackUpdateSchema = v.strictObject({
	name: v.optional(NameSchema, undefined),
	rack_type_id: v.optional(IdSchema, undefined),
	// site_id is immutable after create: rack placement depends on its site.
	location_id: NullableIdSchema,
	tenant_id: NullableIdSchema,
	description: NullableDescriptionSchema,
})

export type RackCreate = v.InferOutput<typeof RackCreateSchema>
export type RackUpdate = v.InferOutput<typeof RackUpdateSchema>

export const RackListQuerySchema = v.object({
	...ListQueryEntries,
	site: OptionalIdListEntry,
	location: OptionalIdListEntry,
	rack_type: OptionalIdListEntry,
	tenant: OptionalIdEntry,
	tenant_group: OptionalIdEntry,
	sort: v.optional(
		v.picklist(['name', 'site', 'location', 'description', 'type', 'height', 'tenant']),
		'name',
	),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})

export type RackListQuery = v.InferOutput<typeof RackListQuerySchema>

// ---------------------------------------------------------------------------
// Wireless networks (SSIDs)
// ---------------------------------------------------------------------------

/** Wi-Fi security modes; `owe` is Enhanced Open. Technical names, untranslated. */
export const WIRELESS_SECURITIES = [
	'open',
	'owe',
	'wpa2-personal',
	'wpa2-wpa3-personal',
	'wpa3-personal',
	'wpa2-enterprise',
	'wpa3-enterprise',
] as const

export const WirelessSecuritySchema = v.picklist(WIRELESS_SECURITIES)

export type WirelessSecurity = v.InferOutput<typeof WirelessSecuritySchema>

/** Display names of the security modes (technical, so untranslated). */
export const WIRELESS_SECURITY_LABELS: Record<WirelessSecurity, string> = {
	open: 'Open',
	owe: 'Enhanced Open (OWE)',
	'wpa2-personal': 'WPA2-Personal',
	'wpa2-wpa3-personal': 'WPA2/WPA3-Personal',
	'wpa3-personal': 'WPA3-Personal',
	'wpa2-enterprise': 'WPA2-Enterprise',
	'wpa3-enterprise': 'WPA3-Enterprise',
}

export const WIRELESS_BANDS = ['2.4ghz', '5ghz', '6ghz'] as const

export const WirelessBandSchema = v.picklist(WIRELESS_BANDS)

export type WirelessBand = v.InferOutput<typeof WirelessBandSchema>

/** Display names of the bands (technical, so untranslated). */
export const WIRELESS_BAND_LABELS: Record<WirelessBand, string> = {
	'2.4ghz': '2.4 GHz',
	'5ghz': '5 GHz',
	'6ghz': '6 GHz',
}

/** How a Wi-Fi port takes part in a network: it broadcasts it (`ap`) or joins it (`client`). */
export const WIRELESS_ROLES = ['ap', 'client'] as const

export const WirelessRoleSchema = v.picklist(WIRELESS_ROLES)

export type WirelessRole = v.InferOutput<typeof WirelessRoleSchema>

/** An SSID: 1 to 32 bytes (UTF-8). */
const SsidSchema = v.pipe(
	v.string(),
	v.trim(),
	v.minLength(1, 'SSID is required'),
	v.check((ssid) => new TextEncoder().encode(ssid).length <= 32, 'An SSID has at most 32 bytes'),
)

const VlanSchema = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(4094))

const WirelessBandsSchema = v.pipe(
	v.array(WirelessBandSchema),
	v.check((bands) => new Set(bands).size === bands.length, 'Bands must be unique'),
)

export const WirelessNetworkCreateSchema = v.strictObject({
	/** The SSID. */
	name: SsidSchema,
	// Required; omitted only by users limited to a single tenant (server fills it).
	tenant_id: v.optional(IdSchema, undefined),
	/** Only ports of devices at this site may take part; null: any site of the tenant. */
	site_id: NullableIdSchema,
	security: v.optional(WirelessSecuritySchema, 'wpa2-personal'),
	bands: v.optional(WirelessBandsSchema, []),
	vlan: v.optional(v.nullable(VlanSchema), null),
	hidden: v.optional(v.boolean(), false),
	guest: v.optional(v.boolean(), false),
	description: DescriptionSchema,
	comments: CommentsSchema,
})

/** The tenant is fixed after create: the members belong to it. */
export const WirelessNetworkUpdateSchema = v.strictObject({
	name: v.optional(SsidSchema, undefined),
	site_id: NullableIdSchema,
	security: v.optional(WirelessSecuritySchema, undefined),
	bands: v.optional(WirelessBandsSchema, undefined),
	vlan: v.optional(v.nullable(VlanSchema), undefined),
	hidden: v.optional(v.boolean(), undefined),
	guest: v.optional(v.boolean(), undefined),
	description: NullableDescriptionSchema,
	comments: v.optional(v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(2000))), undefined),
})

export type WirelessNetworkCreate = v.InferOutput<typeof WirelessNetworkCreateSchema>
export type WirelessNetworkUpdate = v.InferOutput<typeof WirelessNetworkUpdateSchema>

export const WirelessNetworkListQuerySchema = v.object({
	...ListQueryEntries,
	site: OptionalIdListEntry,
	tenant: OptionalIdEntry,
	tenant_group: OptionalIdEntry,
	sort: v.optional(
		v.picklist(['name', 'site', 'security', 'vlan', 'tenant', 'aps', 'clients']),
		'name',
	),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})

export type WirelessNetworkListQuery = v.InferOutput<typeof WirelessNetworkListQuerySchema>

/** A Wi-Fi port's part in one network. */
export const WirelessMembershipSchema = v.strictObject({
	wireless_network_id: IdSchema,
	role: WirelessRoleSchema,
})

export type WirelessMembership = v.InferOutput<typeof WirelessMembershipSchema>

/** All networks of a Wi-Fi port: it broadcasts any number and joins at most one. */
export const WirelessMembershipsSchema = v.pipe(
	v.array(WirelessMembershipSchema),
	v.maxLength(64),
	v.check(
		(rows) =>
			new Set(rows.map((r) => `${r.wireless_network_id}:${r.role}`)).size === rows.length,
		'Each network and role only once',
	),
	v.check(
		(rows) => rows.filter((r) => r.role === 'client').length <= 1,
		'A port joins at most one network',
	),
)

/** Another device in a network of a port, on the opposite role. */
export interface WirelessPeerJson {
	device_id: number
	device_name: string
}

/**
 * A network a port takes part in, with the devices on the other side: the
 * access points for a client, the clients for an access point.
 */
export interface WirelessLinkJson {
	wireless_network_id: number
	name: string
	role: WirelessRole
	peers: WirelessPeerJson[]
}

/** A port in a wireless network, as the network's detail page lists it. */
export interface WirelessMemberJson {
	/** The port. */
	id: number
	interface_name: string
	device_id: number
	device_name: string
	role: WirelessRole
	mac: string | null
	ip_mode: IpMode | null
	ip_addresses: string[]
}

// ---------------------------------------------------------------------------
// IP address management: VLANs, subnets with their ranges and reservations.
// Addresses of devices and VMs stay on their ports; subnets only read them.
// ---------------------------------------------------------------------------

export const VlanCreateSchema = v.strictObject({
	vid: VlanSchema,
	name: NameSchema,
	// Required; omitted only by users limited to a single tenant (server fills it).
	tenant_id: v.optional(IdSchema, undefined),
	/** null: all sites of the tenant. */
	site_id: NullableIdSchema,
	description: DescriptionSchema,
	comments: CommentsSchema,
})

/** The tenant is fixed after create: the subnets belong to it. */
export const VlanUpdateSchema = v.strictObject({
	vid: v.optional(VlanSchema, undefined),
	name: v.optional(NameSchema, undefined),
	site_id: NullableIdSchema,
	description: NullableDescriptionSchema,
	comments: v.optional(v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(2000))), undefined),
})

export type VlanCreate = v.InferOutput<typeof VlanCreateSchema>
export type VlanUpdate = v.InferOutput<typeof VlanUpdateSchema>

export const VlanListQuerySchema = v.object({
	...ListQueryEntries,
	site: OptionalIdListEntry,
	tenant: OptionalIdEntry,
	tenant_group: OptionalIdEntry,
	sort: v.optional(v.picklist(['vid', 'name', 'site', 'tenant', 'subnets']), 'vid'),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})

export type VlanListQuery = v.InferOutput<typeof VlanListQuerySchema>

/** `container`: only groups smaller subnets, hands out no addresses itself. */
export const SUBNET_STATUSES = ['active', 'container', 'reserved', 'deprecated'] as const
export const SubnetStatusSchema = v.picklist(SUBNET_STATUSES)
export type SubnetStatus = v.InferOutput<typeof SubnetStatusSchema>

/**
 * `dhcp`: pool of a DHCP server; `static`: preferred for the next free
 * address; `reserved`: never offered.
 */
export const IP_RANGE_KINDS = ['dhcp', 'static', 'reserved'] as const
export const IpRangeKindSchema = v.picklist(IP_RANGE_KINDS)
export type IpRangeKind = v.InferOutput<typeof IpRangeKindSchema>

const CidrSchema = v.pipe(
	v.string(),
	v.check((raw) => normalizeCidr(raw) !== null, 'Must be a subnet like 10.0.0.0/24'),
	v.transform((raw) => normalizeCidr(raw) ?? raw),
)

/** One address without prefix length, in canonical form. */
const IpHostSchema = v.pipe(
	v.string(),
	v.check((raw) => parseIp(raw) !== null, 'Must be an IP address without /prefix'),
	v.transform((raw) => {
		const ip = parseIp(raw)
		return ip ? formatIp(ip.family, ip.value) : raw
	}),
)

const SubnetNameSchema = v.optional(
	v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(100))),
	undefined,
)
const DnsServersSchema = v.pipe(
	v.array(IpHostSchema),
	v.maxLength(8),
	v.transform((list) => [...new Set(list)]),
)

export const SubnetCreateSchema = v.strictObject({
	cidr: CidrSchema,
	name: SubnetNameSchema,
	// Required; omitted only by users limited to a single tenant (server fills it).
	tenant_id: v.optional(IdSchema, undefined),
	/** null: all sites of the tenant. */
	site_id: NullableIdSchema,
	vlan_id: NullableIdSchema,
	status: v.optional(SubnetStatusSchema, 'active'),
	gateway: v.optional(v.nullable(IpHostSchema), null),
	dns_servers: v.optional(DnsServersSchema, []),
	description: DescriptionSchema,
	comments: CommentsSchema,
})

/** The tenant is fixed after create. */
export const SubnetUpdateSchema = v.strictObject({
	cidr: v.optional(CidrSchema, undefined),
	name: SubnetNameSchema,
	site_id: NullableIdSchema,
	vlan_id: NullableIdSchema,
	status: v.optional(SubnetStatusSchema, undefined),
	gateway: v.optional(v.nullable(IpHostSchema), undefined),
	dns_servers: v.optional(DnsServersSchema, undefined),
	description: NullableDescriptionSchema,
	comments: v.optional(v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(2000))), undefined),
})

export type SubnetCreate = v.InferOutput<typeof SubnetCreateSchema>
export type SubnetUpdate = v.InferOutput<typeof SubnetUpdateSchema>

/** `search` also finds the subnets an IP address lies in. */
export const SubnetListQuerySchema = v.object({
	...ListQueryEntries,
	site: OptionalIdListEntry,
	vlan: OptionalIdListEntry,
	status: v.optional(
		v.pipe(CsvListSchema, v.array(SubnetStatusSchema), v.transform(emptyAsUndefined)),
		undefined,
	),
	tenant: OptionalIdEntry,
	tenant_group: OptionalIdEntry,
	sort: v.optional(v.picklist(['cidr', 'name', 'vlan', 'site', 'status', 'tenant']), 'cidr'),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})

export type SubnetListQuery = v.InferOutput<typeof SubnetListQuerySchema>

/** Params of a range or reservation below its subnet. */
export const SubnetItemParamsSchema = v.object({ id: IdSchema, itemId: IdSchema })

/** Create and (complete) update body of a range. */
export const IpRangeInputSchema = v.strictObject({
	kind: IpRangeKindSchema,
	start_ip: IpHostSchema,
	end_ip: IpHostSchema,
	description: DescriptionSchema,
})
export type IpRangeInput = v.InferOutput<typeof IpRangeInputSchema>

/** Create and (complete) update body of a reservation. */
export const IpReservationInputSchema = v.strictObject({
	address: IpHostSchema,
	/** Host or DNS name. */
	name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(255)),
	/** Set for a DHCP reservation. */
	mac: MacSchema,
	description: DescriptionSchema,
})
export type IpReservationInput = v.InferOutput<typeof IpReservationInputSchema>

/** `exclude`: addresses already picked but not saved yet. */
export const NextAddressQuerySchema = v.object({
	exclude: v.optional(CsvListSchema, undefined),
})

/** Occupancy of a subnet; counts beyond the safe integers (large IPv6 subnets) are null. */
export interface SubnetUsageJson {
	/** Usable addresses. */
	size: number | null
	free: number | null
	/** Distinct addresses of ports, reservations and the gateway. */
	assigned: number
	/** Taken share, 0 to 100: addresses, DHCP and reserved ranges, smaller subnets. */
	percent: number
}

export interface IpRangeJson {
	id: number
	subnet_id: number
	kind: IpRangeKind
	start_ip: string
	end_ip: string
	description: string | null
}

export interface IpReservationJson {
	id: number
	subnet_id: number
	address: string
	name: string
	mac: string | null
	description: string | null
}

/**
 * Likely mistakes: used more than once, static inside a DHCP range, the
 * network or broadcast address, or a prefix length other than the subnet's.
 */
export type IpIssue = 'duplicate' | 'in_dhcp' | 'not_usable' | 'prefix'

/** One use of an address: a port, a reservation, or the gateway no one else documents. */
export interface SubnetAddressJson {
	/** Unique within the subnet only. */
	id: number
	address: string
	gateway: boolean
	/** The port having the address, or the one with the MAC of the reservation. */
	port: {
		kind: 'device' | 'vm'
		owner_id: number
		owner_name: string
		name: string
	} | null
	reservation: IpReservationJson | null
	mac: string | null
	issues: IpIssue[]
}

export interface SubnetRefJson {
	id: number
	cidr: string
	name: string | null
}

/** What a subnet's page shows besides its own row. */
export interface SubnetDetailJson {
	usage: SubnetUsageJson
	/** Subnets around it, largest first. */
	parents: SubnetRefJson[]
	/** Next smaller subnets inside it. */
	children: (SubnetRefJson & { status: SubnetStatus; usage: SubnetUsageJson })[]
	ranges: IpRangeJson[]
	/** Uses of addresses outside the smaller subnets, in address order. */
	addresses: SubnetAddressJson[]
	/** Unused blocks between the smaller subnets; empty without any, except for containers. */
	free_blocks: string[]
}

// Elevation response (server-built, read by the client elevation view).

/** Device sitting on a shelf (consumes no U of its own). */
export interface ElevationShelfDeviceRef {
	id: number
	name: string
	status: string
	device_type_model: string
	role_name: string
	/** Built-in role key (localized label on the client). */
	role_key: string | null
	role_icon: DeviceRoleIcon | null
}

export interface ElevationShelfRef {
	id: number
	name: string | null
	/** Rack face the shelf is mounted on, if set. */
	face: 'front' | 'rear' | null
	/** Bottom-U of the shelf (1-based). */
	position_u: number
	/** U height of the shelf mount hardware (0 for a dummy shelf). */
	mount_height: number
	/** When true, the mount span stays usable for device mounts. */
	mount_usable: boolean
	/** Extra U reserved above the mount (always blocks device mounts). */
	reserved_height: number
	/** NetBox `is_full_depth`: true renders striped on the opposite face, false leaves it free. */
	is_full_depth: boolean
	/** Devices placed on this shelf, by name. */
	devices: ElevationShelfDeviceRef[]
}

export interface ElevationDeviceRef {
	id: number
	name: string
	/** Rack face the device is mounted on, if set. */
	face: 'front' | 'rear' | null
	/** Bottom-U of the device span (1-based). */
	position_u: number
	/** U height consumed on mount (from the device-type template). */
	u_height: number
	status: string
	device_type_id: number
	device_type_model: string
	role_name: string
	/** Built-in role key (localized label on the client). */
	role_key: string | null
	role_icon: DeviceRoleIcon | null
	/** NetBox `is_full_depth`: true renders striped on the opposite face, false leaves it free. */
	is_full_depth: boolean
}

export interface ElevationUnit {
	u: number
	device: ElevationDeviceRef | null
	/** All devices sharing this U, including opposite-face half-depth mounts. */
	devices?: ElevationDeviceRef[]
	/** Shelf blocking this U, if any. */
	shelf: ElevationShelfRef | null
	/** All shelves sharing this U (opposite-face half-depth mounts). */
	shelves?: ElevationShelfRef[]
}

export interface ElevationResponse {
	rack_id: number
	height_u: number
	/** Top-down: highest U first, so the client renders without re-sorting. */
	units: ElevationUnit[]
	/** U blocked by shelves (mount + reserved spans that are not mount-usable). */
	reserved_u: number
	/** All shelves mounted in this rack. */
	shelves: ElevationShelfRef[]
}

// ---------------------------------------------------------------------------
// P3: manufacturers / device templates
// ---------------------------------------------------------------------------

/** Characters of a port name: ASCII letters, German umlauts and ß, digits, `_.-?` and spaces. */
const PORT_NAME_PATTERN = /^[A-Za-z0-9ÄÖÜäöüß_.?\- ]+$/
const PORT_NAME_MESSAGE = 'Must be letters, digits, space, dot, dash, underscore, or question mark'

/**
 * Stub name prefix: count 1 keeps the name verbatim, count N>1 expands to
 * `prefix1..prefixN` (e.g. `eth` x3 -> `eth1..eth3`, `Port ` x8 with 2
 * digits from 17 -> `Port 17..Port 24`). One trailing space stays as the separator.
 * Empty for a run of bare numbers (`01..24`); a single port needs a name,
 * which the stub expansion checks.
 */
export const InterfacePrefixSchema = v.pipe(
	v.string(),
	v.transform(trimStubPrefix),
	v.maxLength(50),
	v.check((prefix) => prefix === '' || PORT_NAME_PATTERN.test(prefix), PORT_NAME_MESSAGE),
)

/** NetBox rack form-factor choices. */
export const RACK_FORM_FACTORS = [
	'2-post frame',
	'4-post frame',
	'4-post cabinet',
	'wall-mounted frame',
	'wall-mounted cabinet',
] as const

export const RackFormFactorSchema = v.picklist(RACK_FORM_FACTORS)

/** Maximum rack height in U. */
export const MAX_RACK_HEIGHT_U = 60

/** Rack units a rack type provides: 1-{@link MAX_RACK_HEIGHT_U} U. */
export const RackHeightSchema = v.pipe(
	v.number(),
	v.integer(),
	v.minValue(1),
	v.maxValue(MAX_RACK_HEIGHT_U),
)

export const ManufacturerCreateSchema = v.strictObject({
	name: NameSchema,
	description: DescriptionSchema,
	website: v.optional(WebsiteSchema, undefined),
	comments: CommentsSchema,
})

export const ManufacturerUpdateSchema = v.strictObject({
	name: v.optional(NameSchema, undefined),
	description: NullableDescriptionSchema,
	website: v.optional(v.nullable(WebsiteSchema), undefined),
	comments: v.optional(v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(2000))), undefined),
})

/** Manufacturer fields an AI update may change. */
export const MANUFACTURER_AI_FIELDS = ['description', 'website'] as const

export type ManufacturerAiField = (typeof MANUFACTURER_AI_FIELDS)[number]

/** `POST /manufacturers/:id/ai-update/apply`: the ticked fields of a reviewed proposal. */
export const ManufacturerAiApplySchema = v.strictObject({
	revision: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
	fields: v.pick(ManufacturerUpdateSchema, MANUFACTURER_AI_FIELDS),
})

export type ManufacturerAiApply = v.InferOutput<typeof ManufacturerAiApplySchema>

export const DeviceTypeCreateSchema = v.strictObject({
	manufacturer_id: IdSchema,
	model: NameSchema,
	u_height: v.optional(DeviceHeightSchema, 1),
	is_full_depth: v.optional(v.boolean(), true),
	part_number: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(100)), undefined),
	spec_url: v.optional(WebsiteSchema, undefined),
	eol_date: v.optional(CalendarDateSchema, undefined),
	description: v.optional(DeviceTypeDescriptionSchema, undefined),
	comments: CommentsSchema,
	default_device_role_id: NullableIdSchema,
})

export const DeviceTypeUpdateSchema = v.strictObject({
	manufacturer_id: v.optional(IdSchema, undefined),
	model: v.optional(NameSchema, undefined),
	u_height: v.optional(DeviceHeightSchema, undefined),
	is_full_depth: v.optional(v.boolean(), undefined),
	part_number: v.optional(v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(100))), undefined),
	spec_url: v.optional(v.nullable(WebsiteSchema), undefined),
	eol_date: v.optional(v.nullable(CalendarDateSchema), undefined),
	description: v.optional(v.nullable(DeviceTypeDescriptionSchema), undefined),
	comments: v.optional(v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(2000))), undefined),
	default_device_role_id: NullableIdSchema,
})

export const RackTypeCreateSchema = v.strictObject({
	manufacturer_id: IdSchema,
	model: NameSchema,
	form_factor: RackFormFactorSchema,
	u_height: RackHeightSchema,
	description: DescriptionSchema,
	comments: CommentsSchema,
})

export const RackTypeUpdateSchema = v.strictObject({
	manufacturer_id: v.optional(IdSchema, undefined),
	model: v.optional(NameSchema, undefined),
	form_factor: v.optional(RackFormFactorSchema, undefined),
	u_height: v.optional(RackHeightSchema, undefined),
	description: NullableDescriptionSchema,
	comments: v.optional(v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(2000))), undefined),
})

/** Display names of the PoE types, written like the Wi-Fi interface types. */
export const POE_TYPE_NAMES: Record<PoeType, string> = {
	'type1-ieee802.3af': 'PoE (IEEE 802.3af, 15 W)',
	'type2-ieee802.3at': 'PoE+ (IEEE 802.3at, 30 W)',
	'type3-ieee802.3bt': 'PoE++ (IEEE 802.3bt, 60 W)',
	'type4-ieee802.3bt': 'PoE++ (IEEE 802.3bt, 100 W)',
}

/** Short PoE type names for tight spots; `POE_TYPE_NAMES` has the standard. */
export const POE_TYPE_SHORT_NAMES: Record<PoeType, string> = {
	'type1-ieee802.3af': 'PoE 15 W',
	'type2-ieee802.3at': 'PoE+ 30 W',
	'type3-ieee802.3bt': 'PoE++ 60 W',
	'type4-ieee802.3bt': 'PoE++ 100 W',
}

/** Stub fields besides the name. */
// Valibot schema inference must stay unannotated
const StubFieldEntries = { ...PortStubFieldEntries, rear_stub_id: v.optional(IdSchema, undefined) }

/**
 * Template stub. `side` makes it a patch-panel stub: rear stubs carry
 * `positions`, front stubs map onto a rear stub of the same type starting
 * at slot `rear_position` (expansion in `server/src/services/templates.ts`).
 */
export const StubCreateSchema = v.pipe(
	v.strictObject({ prefix: InterfacePrefixSchema, ...StubFieldEntries }),
	v.check(
		(s) => s.positions === undefined || s.positions === 1 || s.side === 'rear',
		'Positions are only allowed on rear ports',
	),
	v.check(
		(s) =>
			(s.rear_stub_id === undefined && s.rear_position === undefined) || s.side === 'front',
		'A rear port mapping is only allowed on front ports',
	),
	v.check(
		(s) => s.side !== 'front' || s.rear_stub_id !== undefined,
		'Front ports need a rear port',
	),
)

/** Stub patch; the side is fixed after create. */
export const StubUpdateSchema = v.strictObject({
	prefix: v.optional(InterfacePrefixSchema, undefined),
	count: v.optional(StubCountSchema, undefined),
	digits: v.optional(StubDigitsSchema, undefined),
	start: v.optional(StubStartSchema, undefined),
	kind: v.optional(InterfaceKindSchema, undefined),
	positions: v.optional(PortPositionsSchema, undefined),
	rear_stub_id: v.optional(IdSchema, undefined),
	rear_position: v.optional(PortPositionsSchema, undefined),
	...StubPowerEntries,
})

export type ManufacturerCreate = v.InferOutput<typeof ManufacturerCreateSchema>
export type ManufacturerUpdate = v.InferOutput<typeof ManufacturerUpdateSchema>
export type DeviceTypeCreate = v.InferOutput<typeof DeviceTypeCreateSchema>
export type DeviceTypeUpdate = v.InferOutput<typeof DeviceTypeUpdateSchema>
export type RackTypeCreate = v.InferOutput<typeof RackTypeCreateSchema>
export type RackTypeUpdate = v.InferOutput<typeof RackTypeUpdateSchema>
export type StubCreate = v.InferOutput<typeof StubCreateSchema>
export type StubUpdate = v.InferOutput<typeof StubUpdateSchema>
/** EOL state of a device type; several values match any of them. */
export const DEVICE_TYPE_EOL_FILTERS = ['past', 'announced', 'none'] as const
export type DeviceTypeEolFilter = (typeof DEVICE_TYPE_EOL_FILTERS)[number]

export const ManufacturerListQuerySchema = v.object({
	...ListQueryEntries,
	sort: v.optional(
		v.picklist([
			'name',
			'description',
			'website',
			'device_types',
			'rack_types',
			'devices',
			'past_eol',
		]),
		'name',
	),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})

export const DeviceTypeListQuerySchema = v.object({
	...ListQueryEntries,
	manufacturer: OptionalIdListEntry,
	/** Default role, including its child roles. */
	role: OptionalIdListEntry,
	full_depth: v.optional(looseBoolean(false), undefined),
	eol: v.optional(
		v.pipe(
			CsvListSchema,
			v.array(v.picklist(DEVICE_TYPE_EOL_FILTERS)),
			v.transform(emptyAsUndefined),
		),
		undefined,
	),
	sort: v.optional(
		v.picklist([
			'model',
			'manufacturer',
			'part_number',
			'role',
			'description',
			'comments',
			'u_height',
			'is_full_depth',
			'spec_url',
			'eol_date',
			'devices',
		]),
		'model',
	),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})

export const RackTypeListQuerySchema = v.object({
	...ListQueryEntries,
	manufacturer: OptionalIdListEntry,
	form_factor: v.optional(
		v.pipe(CsvListSchema, v.array(RackFormFactorSchema), v.transform(emptyAsUndefined)),
		undefined,
	),
	/** Rack units (`u_height`). */
	height: v.optional(
		v.pipe(
			CsvListSchema,
			v.array(
				v.pipe(v.union([v.string(), v.number()]), v.transform(Number), RackHeightSchema),
			),
			v.transform(emptyAsUndefined),
		),
		undefined,
	),
	sort: v.optional(
		v.picklist([
			'model',
			'manufacturer',
			'form_factor',
			'u_height',
			'description',
			'comments',
			'racks',
		]),
		'model',
	),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})

export type ManufacturerListQuery = v.InferOutput<typeof ManufacturerListQuerySchema>
export type RackTypeListQuery = v.InferOutput<typeof RackTypeListQuerySchema>
export type DeviceTypeListQuery = v.InferOutput<typeof DeviceTypeListQuerySchema>

/** Port fields a device type owns; everything else stays per device. */
export const TEMPLATE_SYNC_FIELDS = ['kind', 'positions', 'rear_port'] as const
export type TemplateSyncField = (typeof TEMPLATE_SYNC_FIELDS)[number]

export interface TemplateSyncChange {
	field: TemplateSyncField
	from: string | null
	to: string | null
}

/**
 * `GET /devices/:id/template-sync`: how a device's ports differ from its
 * device type, or from the type in `device_type_id` when switching to it.
 * Ports match on side and name; `orphaned` ports have no
 * counterpart in the type and `added` ports none on the device, so an
 * orphaned port can be remapped onto an added port of its side.
 */
export const TemplateSyncQuerySchema = v.object({
	device_type_id: OptionalIdEntry,
})

export interface TemplateSyncPreview {
	unchanged: number
	updated: {
		interface_id: number
		name: string
		side: PortSide | null
		changes: TemplateSyncChange[]
	}[]
	orphaned: {
		interface_id: number
		name: string
		side: PortSide | null
		kind: string
		connected: boolean
		/** Has a location or a floor plan placement, which removing the port deletes. */
		located: boolean
		/** Has a custom name linked to a template port that is gone. */
		linked: boolean
		/** Name of the added port this one most likely became (same side and kind). */
		suggestion: string | null
	}[]
	added: { name: string; side: PortSide | null; kind: string }[]
	/**
	 * The device's role and its type's default role when they differ; null
	 * when they match or the type has no default role.
	 */
	role: { from: { id: number; name: string }; to: { id: number; name: string } } | null
	/**
	 * Why the device's rack mount cannot take the other device type (height,
	 * depth); null when it fits or the type stays.
	 */
	placement_conflict: string | null
}

/**
 * `POST /devices/:id/template-sync`: the decision for every orphaned port.
 * `map` takes on the name of the added port in `target`; `link` makes the
 * port that template port under its own name; `keep` leaves the port as it
 * is; `remove` deletes it (refused while it is cabled). `device_role_id`
 * takes on the type's default role, which must still be that role.
 * `device_type_id` switches the device to that type (previewed with the same
 * `device_type_id`).
 */
export const TemplateSyncApplySchema = v.strictObject({
	device_type_id: v.optional(IdSchema),
	device_role_id: v.optional(IdSchema),
	assignments: v.pipe(
		v.array(
			v.strictObject({
				interface_id: IdSchema,
				action: v.picklist(['map', 'link', 'keep', 'remove']),
				target: v.optional(v.string()),
			}),
		),
		v.maxLength(5000),
	),
})

export type TemplateSyncApply = v.InferOutput<typeof TemplateSyncApplySchema>
export type TemplateSyncAssignment = TemplateSyncApply['assignments'][number]

// ---------------------------------------------------------------------------
// P3b: device roles (NetBox-style functional roles: `Server`, `Switch`, …).
// Shared catalog data (no tenant column): every device carries exactly one.
// ---------------------------------------------------------------------------

/** Built-in device roles: seeded by migration, never renamed or deleted. */
export const DEVICE_ROLE_KEYS = [
	'pc',
	'server',
	'ap',
	'firewall',
	'cloud-key',
	'switch',
	'patch-panel',
	'printer',
	'modem',
	'telephony',
	'ups',
	'poe-injector',
] as const
export type DeviceRoleKey = (typeof DEVICE_ROLE_KEYS)[number]

/**
 * Built-in device type for network devices of undetermined type: seeded by
 * migration; its manufacturer and model are fixed and it is never deleted.
 */
export const UNKNOWN_DEVICE_TYPE_KEY = 'unknown-network-device'

/** Icons a device role can show next to its name; the client maps each to a glyph. */
export const DEVICE_ROLE_ICONS = [
	'desktop',
	'laptop',
	'server',
	'switch',
	'router',
	'firewall',
	'access-point',
	'storage',
	'printer',
	'phone',
	'mobile',
	'display',
	'camera',
	'ups',
	'patch-panel',
	'poe-injector',
	'cloud',
	'virtual',
] as const
export type DeviceRoleIcon = (typeof DEVICE_ROLE_ICONS)[number]

export const DeviceRoleIconSchema = v.picklist(DEVICE_ROLE_ICONS)

/**
 * Where devices of a role are usually assigned: to employees (`personal`),
 * to a desk (`desk`) or to a rack (`rack`). A UI hint only, never enforced.
 */
export const DEVICE_ROLE_ASSIGNMENTS = ['personal', 'desk', 'rack'] as const
export type DeviceRoleAssignment = (typeof DEVICE_ROLE_ASSIGNMENTS)[number]

export const DeviceRoleAssignmentSchema = v.picklist(DEVICE_ROLE_ASSIGNMENTS)

export const DeviceRoleCreateSchema = v.strictObject({
	name: NameSchema,
	parent_id: NullableIdSchema,
	description: DescriptionSchema,
	icon: v.optional(v.nullable(DeviceRoleIconSchema), undefined),
	assignment: v.optional(v.nullable(DeviceRoleAssignmentSchema), undefined),
	can_host_vms: v.optional(v.boolean(), false),
})

export const DeviceRoleUpdateSchema = v.strictObject({
	name: v.optional(NameSchema, undefined),
	parent_id: NullableIdSchema,
	description: NullableDescriptionSchema,
	icon: v.optional(v.nullable(DeviceRoleIconSchema), undefined),
	assignment: v.optional(v.nullable(DeviceRoleAssignmentSchema), undefined),
	can_host_vms: v.optional(v.boolean(), undefined),
})

export type DeviceRoleCreate = v.InferOutput<typeof DeviceRoleCreateSchema>
export type DeviceRoleUpdate = v.InferOutput<typeof DeviceRoleUpdateSchema>

export const DeviceRoleListQuerySchema = v.object({
	...ListQueryEntries,
	parent: OptionalIdEntry,
	can_host_vms: v.optional(looseBoolean(false), undefined),
	sort: v.optional(v.picklist(['name', 'description', 'can_host_vms']), 'name'),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})

export type DeviceRoleListQuery = v.InferOutput<typeof DeviceRoleListQuerySchema>

// ---------------------------------------------------------------------------
// P3c: service catalog (MSP operations). Shared catalog data (no tenant
// column): ticket priorities, service levels (SLA:
// service hours plus response/resolution targets per priority).
// ---------------------------------------------------------------------------

export const DEFAULT_PRIORITY_COLOR = '#6b7280'

/** Hex color as produced by `<input type="color">`: `#rrggbb`. */
export const PriorityColorSchema = v.pipe(v.string(), v.regex(/^#[0-9a-fA-F]{6}$/))

export const PriorityCreateSchema = v.strictObject({
	name: NameSchema,
	/** 1 = most urgent; lists and SLA matrices sort by it. */
	rank: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(99)),
	color: v.optional(PriorityColorSchema, undefined),
	description: DescriptionSchema,
})

export const PriorityUpdateSchema = v.strictObject({
	name: v.optional(NameSchema, undefined),
	color: v.optional(PriorityColorSchema, undefined),
	rank: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(99)), undefined),
	description: NullableDescriptionSchema,
})

export type PriorityCreate = v.InferOutput<typeof PriorityCreateSchema>
export type PriorityUpdate = v.InferOutput<typeof PriorityUpdateSchema>

export const PriorityListQuerySchema = v.object({
	...ListQueryEntries,
	sort: v.optional(v.picklist(['rank', 'name', 'description']), 'rank'),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})

export type PriorityListQuery = v.InferOutput<typeof PriorityListQuerySchema>

/** ISO weekdays: 1 = Monday … 7 = Sunday. */
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const
export type Weekday = (typeof WEEKDAYS)[number]

/** `HH:MM`, 00:00–24:00 (24:00 only makes sense as an end time). */
const TimeOfDaySchema = v.pipe(
	v.string(),
	v.regex(/^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/, 'Must be a time HH:MM'),
)

/**
 * One weekday's service window; times compare as strings since they are
 * zero-padded. An empty `from` and `to` mean the whole day (24 hours).
 */
export const ServiceWindowSchema = v.pipe(
	v.strictObject({
		day: v.picklist(WEEKDAYS),
		from: v.union([TimeOfDaySchema, v.literal('')]),
		to: v.union([TimeOfDaySchema, v.literal('')]),
	}),
	v.check((w) => (w.from === '') === (w.to === ''), 'Set both start and end, or neither'),
	v.check((w) => w.from === '' || w.from < w.to, 'Service window must end after it starts'),
)

export type ServiceWindow = v.InferOutput<typeof ServiceWindowSchema>

/** Service hours: at most one window per weekday; days without one are closed. */
export const ServiceHoursSchema = v.pipe(
	v.array(ServiceWindowSchema),
	v.check(
		(windows) => new Set(windows.map((w) => w.day)).size === windows.length,
		'Each weekday may have only one service window',
	),
)

/**
 * German federal states (ISO 3166-2) whose public holidays pause the SLA
 * clock in addition to the nationwide ones.
 */
export const HOLIDAY_REGIONS = [
	'DE-BW',
	'DE-BY',
	'DE-BE',
	'DE-BB',
	'DE-HB',
	'DE-HH',
	'DE-HE',
	'DE-MV',
	'DE-NI',
	'DE-NW',
	'DE-RP',
	'DE-SL',
	'DE-SN',
	'DE-ST',
	'DE-SH',
	'DE-TH',
] as const
export type HolidayRegion = (typeof HOLIDAY_REGIONS)[number]

export const HolidayRegionSchema = v.picklist(HOLIDAY_REGIONS)

/** Upper bound of a target: one year, in minutes. */
const MAX_TARGET_MINUTES = 365 * 24 * 60

const TargetMinutesSchema = v.pipe(
	v.number(),
	v.integer(),
	v.minValue(1),
	v.maxValue(MAX_TARGET_MINUTES),
)

/**
 * Response/resolution target of one priority, in minutes. The clock runs
 * only within the service hours unless `around_the_clock` is set (e.g. a
 * 24/7 emergency line for P1). No resolution time = best effort.
 */
export const ServiceLevelTargetSchema = v.pipe(
	v.strictObject({
		priority_id: IdSchema,
		response_minutes: TargetMinutesSchema,
		resolution_minutes: v.optional(v.nullable(TargetMinutesSchema), null),
		around_the_clock: v.optional(v.boolean(), false),
	}),
	v.check(
		(t) => t.resolution_minutes === null || t.resolution_minutes >= t.response_minutes,
		'Resolution time must not be shorter than the response time',
	),
)

export type ServiceLevelTarget = v.InferOutput<typeof ServiceLevelTargetSchema>

/** Targets of one service level: at most one per priority. */
const ServiceLevelTargetsSchema = v.pipe(
	v.array(ServiceLevelTargetSchema),
	v.check(
		(targets) => new Set(targets.map((t) => t.priority_id)).size === targets.length,
		'Each priority may have only one target',
	),
)

export const ServiceLevelCreateSchema = v.strictObject({
	name: NameSchema,
	description: DescriptionSchema,
	service_hours: v.optional(ServiceHoursSchema, []),
	holiday_region: v.optional(v.nullable(HolidayRegionSchema), undefined),
	targets: v.optional(ServiceLevelTargetsSchema, []),
})

/** `service_hours` and `targets` replace the stored set when present. */
export const ServiceLevelUpdateSchema = v.strictObject({
	name: v.optional(NameSchema, undefined),
	description: NullableDescriptionSchema,
	service_hours: v.optional(ServiceHoursSchema, undefined),
	holiday_region: v.optional(v.nullable(HolidayRegionSchema), undefined),
	targets: v.optional(ServiceLevelTargetsSchema, undefined),
})

export type ServiceLevelCreate = v.InferOutput<typeof ServiceLevelCreateSchema>
export type ServiceLevelUpdate = v.InferOutput<typeof ServiceLevelUpdateSchema>

export const ServiceLevelListQuerySchema = v.object({
	...ListQueryEntries,
	sort: v.optional(v.picklist(['name', 'description', 'holiday_region', 'targets']), 'name'),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})

export type ServiceLevelListQuery = v.InferOutput<typeof ServiceLevelListQuerySchema>

/** A stored target with its priority, as returned by the API (sorted by rank). */
export interface ServiceLevelTargetJson {
	priority_id: number
	priority_name: string
	priority_rank: number
	response_minutes: number
	resolution_minutes: number | null
	around_the_clock: boolean
}

/**
 * Fields a bundle rule condition tests (`matchesBundleRules` in
 * `bundle_rules.ts`):
 * - `device_role`: the object's role or one of its ancestor roles
 * - `manufacturer`: of a device's type (VMs and employees have none)
 * - `kind`: device, virtual machine or employee
 * - `module`: the device or VM has (`has`) or lacks (`has_not`) a module
 *   attached; employees match neither
 * - `m365_linked`: the employee is linked to a Microsoft 365 user
 *   (devices and VMs never match)
 */
export const BUNDLE_RULE_ID_FIELDS = ['device_role', 'manufacturer'] as const

export type BundleRuleIdField = (typeof BUNDLE_RULE_ID_FIELDS)[number]

/** Yes/no fields (`op: 'is'`, boolean value). */
export const BUNDLE_RULE_FLAG_FIELDS = ['m365_linked'] as const

export type BundleRuleFlagField = (typeof BUNDLE_RULE_FLAG_FIELDS)[number]

export const BUNDLE_RULE_FIELDS = [
	...BUNDLE_RULE_ID_FIELDS,
	'kind',
	'module',
	...BUNDLE_RULE_FLAG_FIELDS,
] as const

export type BundleRuleField = (typeof BUNDLE_RULE_FIELDS)[number]

export const BUNDLE_RULE_ID_OPS = ['in', 'not_in'] as const

export const BUNDLE_RULE_MODULE_OPS = ['has', 'has_not'] as const

/**
 * Object kinds rules match. Employees are opt-in: a rule group matches them
 * only when it has `kind is employee`, so groups without a kind condition
 * keep matching devices and VMs only.
 */
export const BUNDLE_RULE_KINDS = ['device', 'vm', 'employee'] as const

/** Most conditions per group, and groups per bundle. */
export const BUNDLE_RULE_MAX = 20

const BundleRuleIdsSchema = v.pipe(
	v.array(IdSchema),
	v.minLength(1, 'Pick at least one value'),
	v.maxLength(500),
	v.check((ids) => new Set(ids).size === ids.length, 'Values must be unique'),
)

export const BundleRuleConditionSchema = v.variant('field', [
	v.strictObject({
		field: v.picklist(BUNDLE_RULE_ID_FIELDS),
		op: v.picklist(BUNDLE_RULE_ID_OPS),
		ids: BundleRuleIdsSchema,
	}),
	v.strictObject({
		field: v.literal('kind'),
		op: v.literal('is'),
		value: v.picklist(BUNDLE_RULE_KINDS),
	}),
	v.strictObject({
		field: v.literal('module'),
		op: v.picklist(BUNDLE_RULE_MODULE_OPS),
		value: ModuleKeySchema,
	}),
	...BUNDLE_RULE_FLAG_FIELDS.map((field) =>
		v.strictObject({
			field: v.literal(field),
			op: v.literal('is'),
			value: v.boolean(),
		}),
	),
])

export type BundleRuleCondition = v.InferOutput<typeof BundleRuleConditionSchema>

/**
 * How a bundle's monthly lots are counted (`/billing`). A bundle bills one
 * or more metrics, each at most once. The object metrics
 * (`OBJECT_BILLING_METRICS`) are picked per rule group and count the objects
 * of the groups billing them:
 * - `objects`: one lot per matching device, VM and active employee
 *   (employees count for their primary tenant)
 * - `active_ports`: one lot per enabled network port of the matching
 *   devices, connected or not
 * - `presence`: one lot when at least one object matches; groups may name
 *   their flat rate (`presence_name`), and each name is a line of its own
 * - `sum`: the sum of a module's number field (`sum_field`, e.g. the backup
 *   size) over the matching objects that have the module; one lot per
 *   started `sum_step`, a line per field
 * The contract metrics (`CONTRACT_BILLING_METRICS`) are set on the bundle:
 * - `base`: one per contract (base price)
 */
export const BILLING_METRICS = ['objects', 'active_ports', 'presence', 'sum', 'base'] as const

/** Metrics counting the objects of the rule groups that bill them. */
export const OBJECT_BILLING_METRICS = ['objects', 'active_ports', 'presence', 'sum'] as const

export type ObjectBillingMetric = (typeof OBJECT_BILLING_METRICS)[number]

/** Metrics billed per contract, whatever the rules match. */
export const CONTRACT_BILLING_METRICS = ['base'] as const

export type ContractBillingMetric = (typeof CONTRACT_BILLING_METRICS)[number]

/**
 * Metrics of earlier versions, still found in stored periods: `wlan` (one
 * lot with an access point), `switch_ports` (connected ports of switches),
 * `backed_up` (objects marked as backed up), `m365_users` (users of the
 * tenant's last Microsoft 365 sync), `storage` (stored data in GB; one lot
 * per started `step_gb`) and `ports` (connected network ports of the matching
 * devices). Rules and `active_ports` replaced them.
 */
export const LEGACY_BILLING_METRICS = [
	'wlan',
	'switch_ports',
	'backed_up',
	'm365_users',
	'storage',
	'ports',
] as const

/** Metric of a stored or live billing line. */
export const BillingLineMetricSchema = v.picklist([...BILLING_METRICS, ...LEGACY_BILLING_METRICS])

export type BillingLineMetric = v.InferOutput<typeof BillingLineMetricSchema>

/** Default size of one legacy `storage` lot. */
export const STORAGE_STEP_GB_DEFAULT = 500

/** Default size of one `sum` lot. */
export const SUM_STEP_DEFAULT = 1

export const BillingMetricConfigSchema = v.strictObject({
	metric: v.picklist(CONTRACT_BILLING_METRICS),
})

export type BillingMetricConfig = v.InferOutput<typeof BillingMetricConfigSchema>

/** A metric of a stored or live report, possibly a legacy one. */
export interface BillingLineMetricConfig {
	metric: BillingLineMetric
	/** Legacy `storage`: GB per lot. */
	step_gb?: number
	/**
	 * `presence`: the flat rate's custom name (its own line); `sum`: the
	 * `module.field` it adds up.
	 */
	name?: string
	/** `sum`: amount per lot. */
	step?: number
}

/** Most characters of a flat rate's custom name. */
export const PRESENCE_NAME_MAX = 100

/** Contract metrics of a bundle; the object metrics are set per rule group. */
const BillingMetricsSchema = v.pipe(
	v.array(BillingMetricConfigSchema),
	v.maxLength(CONTRACT_BILLING_METRICS.length),
	v.check(
		(list) => new Set(list.map((m) => m.metric)).size === list.length,
		'Each billing metric may appear only once',
	),
)

export const BundleRuleGroupSchema = v.pipe(
	v.strictObject({
		conditions: v.pipe(
			v.array(BundleRuleConditionSchema),
			v.minLength(1, 'A rule group needs a condition'),
			v.maxLength(BUNDLE_RULE_MAX),
		),
		/** What the group's objects are billed as; none: covered, not billed. */
		metrics: v.pipe(
			v.array(v.picklist(OBJECT_BILLING_METRICS)),
			v.check((list) => new Set(list).size === list.length, 'Values must be unique'),
		),
		/**
		 * Custom name of the group's flat rate (`presence`): groups sharing a
		 * name share one line, unnamed ones the metric's own.
		 */
		presence_name: v.optional(
			v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(PRESENCE_NAME_MAX)),
			undefined,
		),
		/** `sum` only: the `module.field` it adds up (`SUMMABLE_FIELD_REFS`). */
		sum_field: v.optional(v.picklist(SUMMABLE_FIELD_REFS), undefined),
		/** `sum` only: amount per lot; defaults to `SUM_STEP_DEFAULT`. */
		sum_step: v.optional(
			v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(1_000_000)),
			undefined,
		),
	}),
	v.check(
		(group) => group.presence_name === undefined || group.metrics.includes('presence'),
		'Only a rule billing the flat rate can name it',
	),
	v.check(
		(group) => (group.sum_field !== undefined) === group.metrics.includes('sum'),
		'A rule billing a sum needs its field, and only such a rule has one',
	),
	v.check(
		(group) => group.sum_step === undefined || group.metrics.includes('sum'),
		'Only a rule billing a sum has a step',
	),
)

export type BundleRuleGroup = v.InferOutput<typeof BundleRuleGroupSchema>

/**
 * Which devices, VMs and employees fall under a bundle and how they are
 * billed: alternatives (OR) of condition groups (AND), each with the
 * metrics it bills. No group matches nothing.
 */
export const BundleRulesSchema = v.pipe(
	v.array(BundleRuleGroupSchema),
	v.maxLength(BUNDLE_RULE_MAX),
	v.check((groups) => {
		const steps = new Map<string, number>()
		return groups.every((g) => {
			if (g.sum_field === undefined) {
				return true
			}
			const step = g.sum_step ?? SUM_STEP_DEFAULT
			const known = steps.get(g.sum_field) ?? step
			steps.set(g.sum_field, step)
			return known === step
		})
	}, 'Rules summing the same field need the same step'),
)

export type BundleRules = v.InferOutput<typeof BundleRulesSchema>

/**
 * Managed-service bundles (`Workplace`, `Server`, …). `device_rules` picks
 * the devices, VMs and employees that fall under the bundle and what they
 * bill; an object may match several bundles and then counts in each.
 * `billing_metrics` holds the contract metrics (`base`).
 */
export const ManagedBundleCreateSchema = v.strictObject({
	name: NameSchema,
	description: DescriptionSchema,
	billing_metrics: v.optional(BillingMetricsSchema, []),
	device_rules: v.optional(BundleRulesSchema, []),
})

export const ManagedBundleUpdateSchema = v.strictObject({
	name: v.optional(NameSchema, undefined),
	description: NullableDescriptionSchema,
	billing_metrics: v.optional(BillingMetricsSchema, undefined),
	device_rules: v.optional(BundleRulesSchema, undefined),
})

export type ManagedBundleCreate = v.InferOutput<typeof ManagedBundleCreateSchema>
export type ManagedBundleUpdate = v.InferOutput<typeof ManagedBundleUpdateSchema>

export const ManagedBundleListQuerySchema = v.object({
	...ListQueryEntries,
	sort: v.optional(v.picklist(['name', 'description', 'tenant_count']), 'name'),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})

/**
 * `POST /managed-bundles/preview`: the billable objects (`active` devices
 * and VMs, active employees) that `device_rules` match, paged
 * and searchable by name.
 */
export const BundlePreviewSchema = v.strictObject({
	device_rules: BundleRulesSchema,
	search: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(200)), ''),
	page: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1)), 1),
	limit: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(200)), 50),
})

export type BundlePreview = v.InferOutput<typeof BundlePreviewSchema>

/** A device, VM or employee a bundle's rules match. */
export interface BundleMatchJson {
	kind: (typeof BUNDLE_RULE_KINDS)[number]
	id: number
	name: string
	/** Devices and VMs: their status; employees: `active` / `inactive`. */
	status: string
	/** Null for employees. */
	device_role_id: number | null
	device_role_name: string | null
	/** Device: `Manufacturer Model`; null for VMs. */
	device_type: string | null
	site_name: string | null
	tenant_id: number | null
	tenant_name: string | null
}

export type ManagedBundleListQuery = v.InferOutput<typeof ManagedBundleListQuerySchema>

// ---------------------------------------------------------------------------
// P4: devices / interfaces
// ---------------------------------------------------------------------------

/**
 * Device and VM lifecycle, in display order: `active` is in service (billed,
 * placeable on floor plans), `inactive` temporarily out of service,
 * `decommissioned` retired for good.
 */
export const DEVICE_STATUSES = ['active', 'inactive', 'decommissioned'] as const

export const DeviceStatusSchema = v.picklist(DEVICE_STATUSES)

export type DeviceStatus = v.InferOutput<typeof DeviceStatusSchema>

/** Device and VM statuses that are billed. */
export const BILLABLE_STATUSES: readonly DeviceStatus[] = ['active']

/** Interface name label (e.g. `eth1`). Same charset as stub prefixes. */
export const InterfaceNameSchema = v.pipe(
	v.string(),
	v.trim(),
	v.minLength(1),
	v.maxLength(100),
	v.regex(PORT_NAME_PATTERN, PORT_NAME_MESSAGE),
)

const OptionalNullablePositionEntry = v.optional(
	v.nullable(v.pipe(v.number(), v.integer(), v.minValue(1))),
	undefined,
)

/** Rack face a device is mounted on. Only meaningful for rack-mounted devices. */
export const DeviceFaceSchema = v.picklist(['front', 'rear'])

export type DeviceFace = v.InferOutput<typeof DeviceFaceSchema>

/** Employees assigned to a device, without duplicates (order is irrelevant). */
const DeviceEmployeeIdsSchema = v.pipe(
	v.array(IdSchema),
	v.maxLength(100),
	v.check((ids) => new Set(ids).size === ids.length, 'Employees must be unique'),
)

export const DeviceCreateSchema = v.strictObject({
	device_type_id: IdSchema,
	device_role_id: IdSchema,
	name: NameSchema,
	status: v.optional(DeviceStatusSchema, 'active'),
	// Placement: send the most specific of rack_id, location_id, site_id. The
	// server derives the rest (rack => location + site, location => site) and
	// overwrites a conflicting site_id/location_id (see `resolvePlacement`).
	site_id: NullableIdSchema,
	location_id: NullableIdSchema,
	rack_id: NullableIdSchema,
	face: v.optional(v.nullable(DeviceFaceSchema), undefined),
	// Unmounted devices leave position_u empty; rack_id may still be set
	// (rack-assigned but unracked) or empty (fully unracked).
	position_u: v.optional(v.nullable(PositionUSchema), undefined),
	// Place on a shelf instead of a U: rack follows the shelf, no position.
	shelf_id: NullableIdSchema,
	serial: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(100)), undefined),
	/** Last day of the warranty. */
	warranty_end: v.optional(v.nullable(CalendarDateSchema), undefined),
	device_id: DeviceIdSchema,
	tenant_id: NullableIdSchema,
	employee_ids: v.optional(DeviceEmployeeIdsSchema, []),
	description: DescriptionSchema,
})

export const DeviceUpdateSchema = v.strictObject({
	// device_type_id changes only via template sync (`TemplateSyncApplySchema`),
	// which remaps the ports and checks the U footprint.
	device_role_id: v.optional(IdSchema, undefined),
	name: v.optional(NameSchema, undefined),
	status: v.optional(DeviceStatusSchema, undefined),
	site_id: NullableIdSchema,
	location_id: NullableIdSchema,
	rack_id: NullableIdSchema,
	face: v.optional(v.nullable(DeviceFaceSchema), undefined),
	position_u: v.optional(v.nullable(PositionUSchema), undefined),
	shelf_id: NullableIdSchema,
	serial: v.optional(v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(100))), undefined),
	warranty_end: v.optional(v.nullable(CalendarDateSchema), undefined),
	device_id: DeviceIdSchema,
	tenant_id: NullableIdSchema,
	/** Replaces the whole assignment; omitted keeps it. */
	employee_ids: v.optional(DeviceEmployeeIdsSchema, undefined),
	description: NullableDescriptionSchema,
})

/**
 * Explicit remount body: `undefined` keeps the current value, `null` clears
 * it. At least one key must be present so an empty body fails loudly.
 */
export const DeviceMoveSchema = v.pipe(
	v.strictObject({
		rack_id: NullableIdSchema,
		position_u: OptionalNullablePositionEntry,
	}),
	v.check(
		(m) => m.rack_id !== undefined || m.position_u !== undefined,
		'Provide at least one of rack_id or position_u',
	),
)

/**
 * `POST /devices/:id/swap`: two U-mounted devices of one rack trade places.
 * Each takes over the other's face; the pair keeps the U range it covers
 * (the upper device ends up at the bottom of it, the lower one at the top).
 */
export const DeviceSwapSchema = v.strictObject({
	other_id: IdSchema,
})

/**
 * `POST /devices/:id/migrate`: hands a device's role in the network over to
 * a replacement (`target_id`). `ports` moves the cable of each old port
 * (`from`) onto a free port of the replacement (`to`); cables of unlisted
 * ports stay. `placement` takes over site, location, rack mount or shelf and
 * the floor-plan markers; `assignment` the tenant and the employees; `vms`
 * the hosted virtual machines, for a node its place in the cluster; `name` the name. `status` is the old device's
 * new status; omitted keeps it.
 */
export const DeviceMigrateSchema = v.strictObject({
	target_id: IdSchema,
	ports: v.pipe(
		v.array(v.strictObject({ from: IdSchema, to: IdSchema })),
		v.maxLength(5000),
		v.check(
			(pairs) => new Set(pairs.map((pair) => pair.from)).size === pairs.length,
			'Each port can only move once',
		),
		v.check(
			(pairs) => new Set(pairs.map((pair) => pair.to)).size === pairs.length,
			'Each port of the new device takes at most one cable',
		),
	),
	placement: v.boolean(),
	assignment: v.boolean(),
	vms: v.boolean(),
	name: v.boolean(),
	status: v.optional(DeviceStatusSchema, undefined),
})

export type DeviceMigrate = v.InferOutput<typeof DeviceMigrateSchema>

/**
 * Port create body. `side` makes it a patch-panel port: rear ports carry
 * `positions`, front ports name a rear port of the same device and a slot
 * on it.
 */
export const InterfaceCreateSchema = v.pipe(
	v.strictObject({
		name: InterfaceNameSchema,
		kind: v.optional(InterfaceKindSchema, 'ethernet'),
		enabled: v.optional(v.boolean(), undefined),
		side: v.optional(v.nullable(PortSideSchema), undefined),
		positions: v.optional(PortPositionsSchema, undefined),
		rear_port_id: v.optional(IdSchema, undefined),
		rear_port_position: v.optional(PortPositionsSchema, undefined),
		mac: MacSchema,
		ip_mode: IpModeSchema,
		ip_addresses: IpAddressListSchema,
	}),
	v.check((body) => hasValidIpConfig(body), IP_CONFIG_MESSAGE),
	v.check(
		(i) => i.positions === undefined || i.positions === 1 || i.side === 'rear',
		'Positions are only allowed on rear ports',
	),
	v.check(
		(i) =>
			(i.rear_port_id === undefined && i.rear_port_position === undefined) ||
			i.side === 'front',
		'A rear port mapping is only allowed on front ports',
	),
	v.check(
		(i) => i.side !== 'front' || i.rear_port_id !== undefined,
		'Front ports need a rear port',
	),
)

/** Port patch; the side is fixed after create. */
export const InterfaceUpdateSchema = v.pipe(
	v.strictObject({
		// `connected` is owned by P5 cables, never edited directly.
		name: v.optional(InterfaceNameSchema, undefined),
		kind: v.optional(InterfaceKindSchema, undefined),
		enabled: v.optional(v.boolean(), undefined),
		positions: v.optional(PortPositionsSchema, undefined),
		rear_port_id: v.optional(IdSchema, undefined),
		rear_port_position: v.optional(PortPositionsSchema, undefined),
		// Outlets (single-position rear ports) only: the room the cable ends in.
		// A placed outlet takes it from its floor plan and rejects it here.
		location_id: NullableIdSchema,
		// Patch-panel ports only: wired up, or just part of the panel.
		patched: v.optional(v.boolean(), undefined),
		// Addresses: only network ports (not patch-panel or power/display ports).
		mac: MacSchema,
		ip_mode: IpModeSchema,
		ip_addresses: IpAddressListSchema,
		// Network ports only: the provider hand-off where the network ends, and
		// the line it connects to (`Telekom DSL 250`); unset WAN clears the name.
		wan: v.optional(v.boolean(), undefined),
		wan_provider: v.optional(
			v.nullable(
				v.pipe(
					v.string(),
					v.trim(),
					v.maxLength(100),
					v.transform((name) => name || null),
				),
			),
			undefined,
		),
		// Wi-Fi ports only: replaces the networks the port broadcasts or joins.
		wireless: v.optional(WirelessMembershipsSchema, undefined),
	}),
	v.check((body) => hasValidIpPatch(body), IP_CONFIG_MESSAGE),
	v.check((body) => body.wan !== false || !body.wan_provider, 'Only WAN ports name a provider'),
)

export const OutletListQuerySchema = v.object({
	...ListQueryEntries,
	/** Only outlets in locations of these sites. */
	site: OptionalIdListEntry,
	/** Only outlets in these locations or their descendants. */
	location: OptionalIdListEntry,
	/** Only outlets with (`true`) or without (`false`) a cable. */
	connected: v.optional(looseBoolean(false), undefined),
	tenant: OptionalIdEntry,
	tenant_group: OptionalIdEntry,
	sort: v.optional(v.picklist(['panel', 'port', 'location', 'site', 'peer']), 'panel'),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})

export type OutletListQuery = v.InferOutput<typeof OutletListQuerySchema>

/**
 * `GET /outlets`: an outlet (patch-panel rear port with a location), with
 * its panel, location and the port cabled to it.
 */
export interface OutletJson {
	/** The outlet (rear port) interface. */
	id: number
	/** Port name on the panel (`12`). */
	name: string
	connected: boolean
	/** The panel device. */
	device_id: number
	device_name: string
	location_id: number
	location_name: string
	site_id: number
	site_name: string
	/** Port at the other end of the outlet's cable, if any. */
	peer: { device_id: number; device_name: string; interface_name: string } | null
}

export type DeviceCreate = v.InferOutput<typeof DeviceCreateSchema>
export type DeviceUpdate = v.InferOutput<typeof DeviceUpdateSchema>
export type DeviceMove = v.InferOutput<typeof DeviceMoveSchema>

export type InterfaceCreate = v.InferOutput<typeof InterfaceCreateSchema>
export type InterfaceUpdate = v.InferOutput<typeof InterfaceUpdateSchema>

/** One character of a jack name: ASCII letters, digits and `_.+-`, plus `/` (generated names). */
const JACK_NAME_CHAR = /^[A-Za-z0-9_.+/-]$/

/** Longest jack name. */
export const JACK_NAME_MAX_LENGTH = 100

/** Distinct characters of `name` a jack name does not allow, in order of appearance. */
export function invalidJackNameChars(name: string): string[] {
	return [...new Set(Array.from(name).filter((ch) => !JACK_NAME_CHAR.test(ch)))]
}

const JackNameSchema = v.pipe(
	v.string(),
	v.trim(),
	v.minLength(1),
	v.maxLength(JACK_NAME_MAX_LENGTH),
	v.check(
		(name) => invalidJackNameChars(name).length === 0,
		(issue) =>
			`Not allowed: ${invalidJackNameChars(String(issue.input))
				.map((ch) => JSON.stringify(ch))
				.join(' ')}; use letters, digits, . - _ / +`,
	),
)

/**
 * `POST /devices/:id/jacks`: groups outlets (single-position rear ports
 * of the panel, in no jack yet) into one jack. Their locations must agree:
 * ports without one take the others'. A placed port's marker becomes the
 * jack's; the other ports' markers are removed.
 */
export const PanelJackCreateSchema = v.strictObject({
	name: JackNameSchema,
	interface_ids: v.pipe(v.array(IdSchema), v.minLength(2), v.maxLength(48)),
})

export type PanelJackCreate = v.InferOutput<typeof PanelJackCreateSchema>

/**
 * `PATCH /devices/:id/jacks/:jackId`: rename a jack and/or set its ports.
 * `interface_ids` lists all its ports: added outlets (free ones of the
 * panel) join as on create, removed ones become single outlets again.
 */
export const PanelJackUpdateSchema = v.strictObject({
	name: v.optional(JackNameSchema, undefined),
	interface_ids: v.optional(
		v.pipe(v.array(IdSchema), v.minLength(2), v.maxLength(48)),
		undefined,
	),
})

export type PanelJackUpdate = v.InferOutput<typeof PanelJackUpdateSchema>

export const DeviceJackParamsSchema = v.object({ id: IdSchema, jackId: IdSchema })

/** Jack of a patch panel; its ports carry `jack_id`, in port order. */
export interface PanelJackJson {
	id: number
	device_id: number
	name: string
	interface_ids: number[]
}

// ---------------------------------------------------------------------------
// Clusters: devices that run VMs as one host (e.g. an HCI system)
// ---------------------------------------------------------------------------

/** Nodes of a cluster, without duplicates (order is irrelevant). */
const ClusterNodeIdsSchema = v.pipe(
	v.array(IdSchema),
	v.maxLength(100),
	v.check((ids) => new Set(ids).size === ids.length, 'Nodes must be unique'),
)

export const ClusterCreateSchema = v.strictObject({
	name: NameSchema,
	// Required; omitted only by users limited to a single tenant (server fills it).
	tenant_id: v.optional(IdSchema, undefined),
	/** Devices of the tenant; the VMs they host move onto the cluster. */
	node_ids: v.optional(ClusterNodeIdsSchema, []),
	description: DescriptionSchema,
	comments: CommentsSchema,
})

/** The tenant is fixed after create: nodes and VMs belong to it. */
export const ClusterUpdateSchema = v.strictObject({
	name: v.optional(NameSchema, undefined),
	/** Replaces the nodes; the cluster keeps its VMs. Omitted keeps them. */
	node_ids: v.optional(ClusterNodeIdsSchema, undefined),
	description: NullableDescriptionSchema,
	comments: v.optional(v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(2000))), undefined),
})

export type ClusterCreate = v.InferOutput<typeof ClusterCreateSchema>
export type ClusterUpdate = v.InferOutput<typeof ClusterUpdateSchema>

export const ClusterListQuerySchema = v.object({
	...ListQueryEntries,
	tenant: OptionalIdEntry,
	tenant_group: OptionalIdEntry,
	sort: v.optional(v.picklist(['name', 'vms', 'tenant', 'description']), 'name'),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})

export type ClusterListQuery = v.InferOutput<typeof ClusterListQuerySchema>

// ---------------------------------------------------------------------------
// Virtual machines (on a host device or a cluster, or hostless: cloud / IaaS).
// A hosted VM carries its host's tenant, so `tenant_id` is only accepted for
// hostless VMs (enforced in the service layer). Setting one kind of host in
// an update clears the other.
// ---------------------------------------------------------------------------

export const VirtualMachineCreateSchema = v.strictObject({
	host_device_id: NullableIdSchema,
	cluster_id: NullableIdSchema,
	device_role_id: IdSchema,
	name: NameSchema,
	status: v.optional(DeviceStatusSchema, 'active'),
	tenant_id: NullableIdSchema,
	employee_id: NullableIdSchema,
	description: DescriptionSchema,
})

export const VirtualMachineUpdateSchema = v.strictObject({
	host_device_id: NullableIdSchema,
	cluster_id: NullableIdSchema,
	device_role_id: v.optional(IdSchema, undefined),
	name: v.optional(NameSchema, undefined),
	status: v.optional(DeviceStatusSchema, undefined),
	tenant_id: NullableIdSchema,
	employee_id: NullableIdSchema,
	description: NullableDescriptionSchema,
})

/** Network port of a VM (a VM has no interfaces): name plus addresses. */
export const VmInterfaceCreateSchema = v.pipe(
	v.strictObject({
		name: InterfaceNameSchema,
		mac: MacSchema,
		ip_mode: IpModeSchema,
		ip_addresses: IpAddressListSchema,
	}),
	v.check((body) => hasValidIpConfig(body), IP_CONFIG_MESSAGE),
)

export const VmInterfaceUpdateSchema = v.pipe(
	v.strictObject({
		name: v.optional(InterfaceNameSchema, undefined),
		mac: MacSchema,
		ip_mode: IpModeSchema,
		ip_addresses: IpAddressListSchema,
	}),
	v.check((body) => hasValidIpPatch(body), IP_CONFIG_MESSAGE),
)

export const VmInterfaceParamsSchema = v.object({ id: IdSchema, ifaceId: IdSchema })

export type VmInterfaceCreate = v.InferOutput<typeof VmInterfaceCreateSchema>
export type VmInterfaceUpdate = v.InferOutput<typeof VmInterfaceUpdateSchema>

/** Network port of a virtual machine. */
export interface VmInterfaceJson {
	id: number
	vm_id: number
	name: string
	mac: string | null
	ip_mode: IpMode | null
	ip_addresses: string[]
}

export type VirtualMachineCreate = v.InferOutput<typeof VirtualMachineCreateSchema>
export type VirtualMachineUpdate = v.InferOutput<typeof VirtualMachineUpdateSchema>

/** Row kinds of the device list: physical devices and virtual machines. */
export const DEVICE_LIST_KINDS = ['device', 'vm'] as const

export const DeviceListKindSchema = v.picklist(DEVICE_LIST_KINDS)

export type DeviceListKind = v.InferOutput<typeof DeviceListKindSchema>

/** Days before its end from which a warranty counts as expiring. */
export const WARRANTY_EXPIRING_DAYS = 90
/** Longest window `?warranty_days=` accepts. */
export const WARRANTY_MAX_DAYS = 3650

/** Warranty state of a device; several values match any of them. */
export const DEVICE_WARRANTY_FILTERS = ['expired', 'expiring', 'none'] as const
export type DeviceWarrantyFilter = (typeof DEVICE_WARRANTY_FILTERS)[number]

export const DeviceListQuerySchema = v.object({
	...ListQueryEntries,
	site: OptionalIdEntry,
	/** Devices directly in this location (hides VMs). */
	location: OptionalIdEntry,
	rack: OptionalIdListEntry,
	role: OptionalIdListEntry,
	/** Devices and VMs of none of these roles (nor their child roles). */
	role_not: OptionalIdListEntry,
	device_type: OptionalIdEntry,
	/** Devices whose type comes from one of these manufacturers (hides VMs). */
	manufacturer: OptionalIdListEntry,
	employee: OptionalIdListEntry,
	/** Devices at a desk of one of these employees (hides VMs). */
	desk_employee: OptionalIdListEntry,
	/** Devices at this desk, in it or below it (hides VMs). */
	desk: OptionalIdEntry,
	tenant: OptionalIdEntry,
	tenant_group: OptionalIdEntry,
	/** Devices and VMs in one of these statuses (`?status=inactive,decommissioned`). */
	status: v.optional(
		v.pipe(CsvListSchema, v.array(DeviceStatusSchema), v.transform(emptyAsUndefined)),
		undefined,
	),
	/** Only physical devices without employees, rack, location or floor plan placement. */
	available: v.optional(looseBoolean(false), undefined),
	/** Placed = U-mounted; unplaced = neither mounted nor rack-assigned. */
	placed: v.optional(looseBoolean(false), undefined),
	/** Devices only, VMs only, or both (omitted). */
	kind: v.optional(DeviceListKindSchema, undefined),
	/** VMs running on this host device (hides devices). */
	host: OptionalIdEntry,
	/** Nodes of this cluster and the VMs running on it. */
	cluster: OptionalIdEntry,
	/** Devices with a port that can be cabled to this interface (hides VMs). */
	compatible_with: OptionalIdEntry,
	/** Devices a circuit passes through: patch panels and PoE injectors (hides VMs). */
	pass_through: v.optional(looseBoolean(false), undefined),
	/** Devices whose type is at least 1 U high, i.e. can be U-mounted (hides VMs). */
	mountable: v.optional(looseBoolean(false), undefined),
	/** Devices whose type is past its EOL date, or the others when false (hides VMs). */
	past_eol: v.optional(looseBoolean(false), undefined),
	/** Devices in one of these warranty states (hides VMs). */
	warranty: v.optional(
		v.pipe(
			CsvListSchema,
			v.array(v.picklist(DEVICE_WARRANTY_FILTERS)),
			v.transform(emptyAsUndefined),
		),
		undefined,
	),
	/** Window of the `expiring` warranty state in days. */
	warranty_days: v.optional(coercedInt(1, WARRANTY_MAX_DAYS, WARRANTY_EXPIRING_DAYS), undefined),
	/** Devices and VMs with one of these modules attached (`?module=backup,rental`). */
	module: v.optional(
		v.pipe(CsvListSchema, v.array(ModuleKeySchema), v.transform(emptyAsUndefined)),
		undefined,
	),
	sort: v.optional(
		v.picklist([
			'name',
			'status',
			'device_id',
			'role',
			'type',
			'mount',
			'employee',
			'tenant',
			'site',
			'location',
			'floorplan',
			'serial',
			'warranty_end',
			'description',
			// A module field (`backup.size_gb`).
			...LIST_FIELD_REFS,
		]),
		'name',
	),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})

export const InterfaceListQuerySchema = v.object({
	...ListQueryEntries,
	device: OptionalIdEntry,
	connected: v.optional(looseBoolean(false), undefined),
})

export type DeviceListQuery = v.InferOutput<typeof DeviceListQuerySchema>

// ---------------------------------------------------------------------------
// Shelves (rack fixtures, fully separate from devices)
// ---------------------------------------------------------------------------

/** U height of the shelf mount hardware: 0 = dummy shelf without a mounting band. */
export const ShelfMountHeightSchema = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(60))

/** Extra U reserved above the mount: 0 = none. */
export const ShelfReservedHeightSchema = v.pipe(
	v.number(),
	v.integer(),
	v.minValue(0),
	v.maxValue(60),
)

export const ShelfCreateSchema = v.strictObject({
	name: v.optional(v.nullable(NameSchema), null),
	rack_id: IdSchema,
	face: v.optional(v.nullable(DeviceFaceSchema), undefined),
	position_u: PositionUSchema,
	mount_height: v.optional(ShelfMountHeightSchema, 1),
	/** When true, the mount span stays usable for device mounts. */
	mount_usable: v.optional(v.boolean(), false),
	reserved_height: v.optional(ShelfReservedHeightSchema, 0),
	/** NetBox `is_full_depth`: false allows opposite-face half-depth sharing. */
	is_full_depth: v.optional(v.boolean(), true),
	description: DescriptionSchema,
})

export const ShelfUpdateSchema = v.strictObject({
	name: v.optional(v.nullable(NameSchema), undefined),
	rack_id: v.optional(IdSchema, undefined),
	face: v.optional(v.nullable(DeviceFaceSchema), undefined),
	position_u: v.optional(PositionUSchema, undefined),
	mount_height: v.optional(ShelfMountHeightSchema, undefined),
	mount_usable: v.optional(v.boolean(), undefined),
	reserved_height: v.optional(ShelfReservedHeightSchema, undefined),
	is_full_depth: v.optional(v.boolean(), undefined),
	description: NullableDescriptionSchema,
})

export type ShelfCreate = v.InferOutput<typeof ShelfCreateSchema>
export type ShelfUpdate = v.InferOutput<typeof ShelfUpdateSchema>

export const ShelfListQuerySchema = v.object({
	...ListQueryEntries,
	rack: OptionalIdEntry,
	sort: v.optional(v.picklist(['name']), 'name'),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})

// ---------------------------------------------------------------------------
// P5: cables (L1)
// ---------------------------------------------------------------------------

/** Cable lifecycle label. `connected` is the normal live state. */
export const CableStatusSchema = v.picklist(['connected', 'planned', 'decommissioned'])

export type CableStatus = v.InferOutput<typeof CableStatusSchema>

/** Cable kind label (e.g. `cat6`, `fiber-om4`, `dac`). Free-form, like interface kinds. */
export const CableKindSchema = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(50))

export const CableLabelSchema = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200))

export const CableCreateSchema = v.strictObject({
	a_interface_id: IdSchema,
	b_interface_id: IdSchema,
	status: v.optional(CableStatusSchema, 'connected'),
	kind: v.optional(CableKindSchema, undefined),
	label: v.optional(CableLabelSchema, undefined),
	description: DescriptionSchema,
})

export const CableUpdateSchema = v.strictObject({
	// Endpoints are immutable after create: re-cabling is delete + recreate
	// so both `connected` flags stay consistent.
	status: v.optional(CableStatusSchema, undefined),
	kind: v.optional(v.nullable(CableKindSchema), undefined),
	label: v.optional(v.nullable(CableLabelSchema), undefined),
	description: NullableDescriptionSchema,
})

/** The cables of one path (e.g. through patch panels), created all or none. */
export const CablePathCreateSchema = v.strictObject({
	cables: v.pipe(v.array(CableCreateSchema), v.minLength(1), v.maxLength(32)),
})

/** Convenience connect body: `POST` one end in the path, the peer in the body. */
export const InterfaceConnectSchema = v.strictObject({
	peer_interface_id: IdSchema,
})

export type CableCreate = v.InferOutput<typeof CableCreateSchema>
export type CableUpdate = v.InferOutput<typeof CableUpdateSchema>

export const CableListQuerySchema = v.object({
	...ListQueryEntries,
	status: v.optional(CableStatusSchema, undefined),
	/** Filter to cables touching this interface (either end). */
	interface: OptionalIdEntry,
	/** Filter to cables touching any interface of this device (either end). */
	device: OptionalIdEntry,
})

/** One peer link in a per-device trace. */
export interface TracePeerInterface {
	id: number
	name: string
	kind: string
	/** Patch-panel side; `null` for a normal port. */
	side: PortSide | null
}

export interface TracePeerDevice {
	id: number
	name: string
}

export interface TraceLink {
	cable_id: number
	cable_label: string | null
	cable_status: string
	local_interface: TracePeerInterface
	peer_device: TracePeerDevice
	peer_interface: TracePeerInterface
}

/**
 * One cable hop in a multi-hop trace path (`from` -> `to`). After a hop
 * into a patch panel, the next hop's `from_interface` is the paired port
 * the signal passed through to.
 */
export interface TraceHop {
	cable_id: number
	cable_label: string | null
	cable_status: string
	from_device: TracePeerDevice
	from_interface: TracePeerInterface
	to_device: TracePeerDevice
	to_interface: TracePeerInterface
}

/** One shortest path from a trace source to a reachable device. */
export interface TracePath {
	hops: TraceHop[]
	end_device: TracePeerDevice
	/**
	 * The path fanned out of a multi-position rear port without a known
	 * position (NetBox split), so it is one of several possible circuits.
	 */
	split: boolean
}

/** One patch panel or PoE injector an end-to-end circuit passes through. */
export interface TracePanelPass {
	kind: 'panel' | 'injector'
	device: TracePeerDevice
	in_interface: TracePeerInterface
	/**
	 * Port the signal leaves by; `null` when no front port maps the slot, or
	 * nothing is cabled behind the injector.
	 */
	out_interface: TracePeerInterface | null
}

/**
 * End-to-end peer of a port cabled to a patch panel or PoE injector: the
 * far end after every one on the way, e.g. "→ PC-123 via PP-A 12 · PP-B 12".
 */
export interface TraceEndToEnd {
	local_interface_id: number
	/** Far end; `null` when the circuit ends uncabled inside a panel or injector. */
	end_device: TracePeerDevice | null
	end_interface: TracePeerInterface | null
	via: TracePanelPass[]
	split: boolean
}

export interface DeviceTraceResponse {
	device_id: number
	links: TraceLink[]
	/** Shortest-path multi-hop traces (depth-limited, see TraceQuerySchema). */
	paths: TracePath[]
	/** End-to-end peers of the local ports cabled to a patch panel. */
	end_to_end: TraceEndToEnd[]
}

/** Per-interface trace: all shortest paths starting at one port. */
export interface InterfaceTraceResponse {
	start_device: TracePeerDevice
	start_interface: TracePeerInterface
	paths: TracePath[]
	/** End-to-end peers when the port is cabled to a patch panel. */
	end_to_end: TraceEndToEnd[]
}

/** Per-cable trace: endpoints plus onward paths from each side. */
export interface CableTraceResponse {
	cable_id: number
	cable_label: string | null
	cable_status: string
	a_device: TracePeerDevice
	a_interface: TracePeerInterface
	b_device: TracePeerDevice
	b_interface: TracePeerInterface
	paths_from_a: TracePath[]
	paths_from_b: TracePath[]
}

/**
 * Trace depth query (`?depth=`): how many cable hops a multi-hop trace may
 * follow. Capped at 10 so a dense mesh cannot explode the response.
 */
export const TraceQuerySchema = v.object({
	depth: coercedInt(1, 10, 4),
})

// ---------------------------------------------------------------------------
// P7: users / roles / permissions
// ---------------------------------------------------------------------------

/**
 * Permissions a role can grant. `view` / `edit` / `delete` cover every
 * inventory and catalog resource at once (`edit` = create + update,
 * including CSV import). The rest gate the admin areas. The two
 * integration permissions are cumulative like view / edit / delete:
 * `integrations.write` works on the matching and report pages (links,
 * imports, pushing changes), `integrations.manage` (granted together with
 * `integrations.write`) also opens the integrations page: credentials,
 * enable, remove, syncs, Microsoft 365 consent, the calendar sync;
 * the two ticket permissions are cumulative too: `tickets.write` opens, reads
 * and comments tickets in the external ticket system (TANSS),
 * `tickets.manage` (granted together with `tickets.write`) also shows their
 * internal comments;
 * `contacts.directory` reads the contact directory (`/directory/contacts`),
 * e.g. for the AGFEO Dashboard LDAP plugin. `employees.tenants` changes the
 * tenants of existing employees (with `edit`), which also changes the
 * tenant scope of the employee's account. `ai.use` sends prompts to the
 * configured AI provider (`[ai]` in the server config). `settings.manage`
 * edits the global settings (`/global-settings`), e.g. the default AI models.
 * The two billing permissions are cumulative too: `billing.read` shows the
 * monthly lot counts (`/billing`), a tenant-scoped reader only those of its
 * own tenants; `billing.manage` (granted together with `billing.read`, global
 * accounts only) also snapshots and finalizes them and changes the rules and
 * billing metrics of the managed bundles (which objects a bundle bills, base price). `external_links.view` shows links into the external systems'
 * web UIs (TANSS, Octoja, UniFi, …); it only hides them in the UI, the API
 * still returns the external URLs.
 */
export const PERMISSIONS = [
	'view',
	'edit',
	'delete',
	'users.manage',
	'employees.tenants',
	'changelog.view',
	'audit_log.view',
	'integrations.write',
	'integrations.manage',
	'tickets.write',
	'tickets.manage',
	'contacts.directory',
	'ai.use',
	'settings.manage',
	'billing.read',
	'billing.manage',
	'external_links.view',
] as const

export const PermissionSchema = v.picklist(PERMISSIONS)

export type Permission = v.InferOutput<typeof PermissionSchema>

const PermissionListSchema = v.pipe(
	v.array(PermissionSchema),
	v.transform((list) => PERMISSIONS.filter((p) => list.includes(p))),
)

/** Identity of the signed-in user, returned by `GET /auth/me` and parsed by the client. */
export const SessionUserSchema = v.object({
	username: v.string(),
	role: v.object({ id: v.number(), name: v.string() }),
	permissions: v.array(v.picklist(PERMISSIONS)),
	/** Tenants the user is limited to; null when global. */
	tenant_ids: v.nullable(v.array(v.number())),
	/** The employee behind the account, if linked. */
	employee_id: v.nullable(v.number()),
	/**
	 * Role the session views the app as ("view as role" in the account
	 * settings); null = own role. `permissions` are this role's while set,
	 * `role` stays the user's own.
	 */
	view_as: v.nullable(v.object({ id: v.number(), name: v.string() })),
})

export type SessionUser = v.InferOutput<typeof SessionUserSchema>

/** `PUT /auth/view-as`: the role to view the app as, null to return to the own role. */
export const ViewAsSchema = v.strictObject({
	role_id: v.nullable(IdSchema),
})

/** A role offered by `GET /auth/view-as`: one granting nothing the user's own role lacks. */
export interface ViewAsRoleJson {
	id: number
	name: string
	description: string | null
}

/**
 * Roles bundle permissions and are assigned to users (one role per user).
 * Users whose role grants `users.manage` are always global (no tenant
 * scope); everyone else with tenants is strictly limited to them
 * (null-tenant rows are invisible to them).
 */
export const RoleCreateSchema = v.strictObject({
	name: NameSchema,
	description: DescriptionSchema,
	permissions: v.optional(PermissionListSchema, []),
})

export const RoleUpdateSchema = v.strictObject({
	name: v.optional(NameSchema, undefined),
	description: NullableDescriptionSchema,
	permissions: v.optional(PermissionListSchema, undefined),
})

export const RoleListQuerySchema = v.object({
	...ListQueryEntries,
	sort: v.optional(v.picklist(['name', 'description', 'users']), 'name'),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})

/** Role as returned by `/roles`; `user_count` drives the delete guard in the UI. */
export interface RoleJson {
	id: number
	name: string
	description: string | null
	permissions: Permission[]
	user_count: number
}

export type RoleCreate = v.InferOutput<typeof RoleCreateSchema>
export type RoleUpdate = v.InferOutput<typeof RoleUpdateSchema>
export type RoleListQuery = v.InferOutput<typeof RoleListQuerySchema>

/**
 * Accounts of employees carry the person (name, mail, tenants) and sign in
 * with the employee's primary mail address, so `username` is only given
 * (and required) without `employee_id`. Their tenant scope is exactly the
 * employee's tenants. Accounts without employee carry their own scope in
 * `tenant_ids` (empty = global); it must be empty with `employee_id` and for
 * roles granting `users.manage`.
 */
const UserTenantIdsSchema = v.pipe(
	v.array(IdSchema),
	v.maxLength(500),
	v.transform((ids) => [...new Set(ids)]),
)

export const UserCreateSchema = v.strictObject({
	username: v.optional(UsernameSchema, undefined),
	password: v.pipe(v.string(), v.minLength(1), v.maxLength(1024)),
	role_id: IdSchema,
	tenant_ids: v.optional(UserTenantIdsSchema, []),
	employee_id: NullableIdSchema,
})

export const UserUpdateSchema = v.strictObject({
	role_id: v.optional(IdSchema, undefined),
	tenant_ids: v.optional(UserTenantIdsSchema, undefined),
	employee_id: NullableIdSchema,
	password: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(1024)), undefined),
})

export const UserListQuerySchema = v.object({
	...ListQueryEntries,
	role: OptionalIdListEntry,
	tenant: OptionalIdEntry,
	employee: OptionalIdEntry,
	sort: v.optional(v.picklist(['username', 'employee', 'role']), 'username'),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})

/** Public user shape: password hashes never leave the server. */
export interface UserJson {
	id: number
	username: string
	role_id: number
	role_name: string
	/**
	 * Tenant scope: the employee's tenants for linked accounts, else the
	 * account's own; empty = global (all tenants).
	 */
	tenant_ids: number[]
	/** Linked employee (the person behind the account), if any. */
	employee_id: number | null
	employee_name: string | null
	/** False when the linked employee is inactive: the account cannot sign in. */
	active: boolean
}

export type UserCreate = v.InferOutput<typeof UserCreateSchema>
export type UserUpdate = v.InferOutput<typeof UserUpdateSchema>
export type UserListQuery = v.InferOutput<typeof UserListQuerySchema>

/**
 * API tokens (`users.manage`): let external systems call the external API
 * (`/external/…`, `Authorization: Bearer <token>`). A token acts for no user;
 * `tenant_id` limits it to one tenant, null = all tenants. The secret is
 * shown once on creation and stored only as a hash.
 */
/** Lifetimes offered for a new API token, in days; the first is the longest allowed. */
export const API_TOKEN_VALID_DAYS = [30, 90, 180, 365] as const

export const API_TOKEN_DEFAULT_DAYS = 90

/** A token always expires: `valid_days` after creation, at most a year. */
export const ApiTokenCreateSchema = v.strictObject({
	name: NameSchema,
	tenant_id: NullableIdSchema,
	valid_days: v.pipe(
		v.number(),
		v.integer(),
		v.minValue(1),
		v.maxValue(Math.max(...API_TOKEN_VALID_DAYS)),
	),
})

export type ApiTokenCreate = v.InferOutput<typeof ApiTokenCreateSchema>

export const ApiTokenListQuerySchema = v.object({
	...ListQueryEntries,
	sort: v.optional(v.picklist(['name', 'created_at', 'expires_at', 'last_used_at']), 'name'),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})

export type ApiTokenListQuery = v.InferOutput<typeof ApiTokenListQuerySchema>

export interface ApiTokenJson {
	id: number
	name: string
	/** First characters of the secret, to tell tokens apart. */
	prefix: string
	/** Tenant the token is limited to; null = all tenants. */
	tenant_id: number | null
	/** Unix seconds. */
	created_at: number
	created_by: string
	/** Unix seconds; the token is rejected from then on. */
	expires_at: number
	/** Unix seconds of the last accepted request; null = never used. */
	last_used_at: number | null
}

/** `POST /api-tokens`: the new token with its secret, returned only here. */
export interface ApiTokenCreatedJson extends ApiTokenJson {
	token: string
}

// ---------------------------------------------------------------------------
// Audit log (admin-only, read-only)
// ---------------------------------------------------------------------------

/**
 * `password.change`: a user changed their own password. `password.reset`: a
 * user manager set another account's password (`AuditUserDetail`).
 * `passkey.*`: a user added or removed one of their passkeys; logins with a
 * passkey carry the same `AuditPasskeyDetail`.
 * `user.role_change`: an account got a role, on creation or by a change
 * (`AuditUserDetail` with the roles). `role.*`: a role was created, deleted,
 * renamed or had its permissions changed (`AuditRoleDetail`).
 * `integration.ticket_create`: a ticket was opened in an external system
 * (`AuditTicketDetail`). `integration.ticket_comment`: a comment or files
 * were added to one (`AuditTicketDetail`).
 */
export const AUDIT_EVENTS = [
	'login.success',
	'login.failure',
	'password.change',
	'password.reset',
	'passkey.create',
	'passkey.delete',
	'user.role_change',
	'role.create',
	'role.update',
	'role.delete',
	'api_token.create',
	'api_token.delete',
	'integration.device_create',
	'integration.device_update',
	'integration.ticket_create',
	'integration.ticket_comment',
] as const

export const AuditEventSchema = v.picklist(AUDIT_EVENTS)

export type AuditEvent = v.InferOutput<typeof AuditEventSchema>

/** `search` matches username, target user, role name, device name, ticket title, tenant name, API token name, passkey name, peer IP or forwarded-for. Defaults to newest first. */
export const AuditLogListQuerySchema = v.object({
	...ListQueryEntries,
	event: v.optional(
		v.pipe(CsvListSchema, v.array(AuditEventSchema), v.transform(emptyAsUndefined)),
		undefined,
	),
	sort: v.optional(
		v.picklist(['created_at', 'event', 'username', 'ip', 'user_agent']),
		'created_at',
	),
	order: v.optional(v.picklist(['asc', 'desc']), 'desc'),
})

export type AuditLogListQuery = v.InferOutput<typeof AuditLogListQuerySchema>

/**
 * A device written to an external system: created there from conex
 * (`integration.device_create`) or one field overwritten
 * (`integration.device_update`, with `field`, `from` and `to`).
 */
export interface AuditDeviceDetail {
	provider: IntegrationProvider
	/** Null for an external device written without a conex counterpart. */
	device_id: number | null
	/** Name at the time of the change: in conex, else the external one. */
	device_name: string
	external_id: string
	field?: ExternalPushField | 'port_enabled' | 'status'
	/** One-based port number of a `port_enabled` update. */
	port_number?: number
	from?: string | null
	to?: string | null
}

/**
 * Account a `password.reset` or `user.role_change` acted upon. Role changes
 * carry the role names; `from_role` is null when the account was created.
 */
export interface AuditUserDetail {
	target_username: string
	from_role?: string | null
	to_role?: string
}

/**
 * Role a `role.*` event acted upon, by its name after the change. For
 * `role.create`/`role.delete`, `added`/`removed` list all its permissions.
 */
export interface AuditRoleDetail {
	role_id: number
	role_name: string
	/** Previous name when `role.update` renamed it. */
	renamed_from?: string
	added?: Permission[]
	removed?: Permission[]
}

/** Ticket an `integration.ticket_*` event opened or added to; names as they were then. */
export interface AuditTicketDetail {
	provider: IntegrationProvider
	/** Ticket id in the external system. */
	ticket_id: number
	title: string
	tenant_id: number
	tenant_name: string
	device_id?: number
	device_name?: string
}

/** API token an `api_token.*` event acted upon, named as it was then. */
export interface AuditApiTokenDetail {
	token_id: number
	token_name: string
	/** First characters of the secret. */
	prefix: string
	/** Tenant the token is limited to; null = all tenants. */
	tenant_name: string | null
	/** Unix seconds; absent in entries written before tokens expired. */
	expires_at?: number
}

/** Passkey added, removed or signed in with; null name = not known to conex. */
export interface AuditPasskeyDetail {
	passkey_name: string | null
}

export type AuditDetail =
	| AuditDeviceDetail
	| AuditUserDetail
	| AuditRoleDetail
	| AuditTicketDetail
	| AuditApiTokenDetail
	| AuditPasskeyDetail

export interface AuditLogEntryJson {
	id: number
	/** Unix seconds. */
	created_at: number
	event: AuditEvent
	/** Acting user (for logins, the attempted username). */
	username: string
	user_id: number | null
	/** Event-specific context; null for password logins and own password changes. */
	detail: AuditDetail | null
	/** Socket peer address. */
	ip: string
	/** Raw `X-Forwarded-For` header, if sent (client-controlled). */
	forwarded_for: string | null
	user_agent: string | null
}

// ---------------------------------------------------------------------------
// Attachments: images owned by one site, location or rack
// ---------------------------------------------------------------------------

/** Accepted image types, detected server-side from the magic bytes. */
export const ATTACHMENT_MIMES = ['image/png', 'image/jpeg'] as const

export type AttachmentMime = (typeof ATTACHMENT_MIMES)[number]

/** Upload limit per image file. */
export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024

/** Exactly one of the three owner keys must be set. */
function hasOneOwner(...owners: (number | undefined)[]): boolean {
	return owners.filter((id) => id !== undefined).length === 1
}

const ONE_OWNER = 'Exactly one of site, location or rack is required'

/** Multipart file field: presence and size; the type is checked from the bytes. */
const AttachmentFileSchema = v.pipe(
	v.file('A file is required'),
	v.maxSize(ATTACHMENT_MAX_BYTES, 'Image is larger than 10 MB'),
)

/** `?site=`, `?location=` or `?rack=`: the attachments of one owner. */
export const AttachmentListQuerySchema = v.pipe(
	v.object({
		site: OptionalIdEntry,
		location: OptionalIdEntry,
		rack: OptionalIdEntry,
	}),
	v.check((q) => hasOneOwner(q.site, q.location, q.rack), ONE_OWNER),
)

/** Multipart upload body (form fields arrive as strings). */
export const AttachmentCreateSchema = v.pipe(
	v.strictObject({
		file: AttachmentFileSchema,
		site_id: v.optional(IdSchema, undefined),
		location_id: v.optional(IdSchema, undefined),
		rack_id: v.optional(IdSchema, undefined),
		description: DescriptionSchema,
	}),
	v.check((body) => hasOneOwner(body.site_id, body.location_id, body.rack_id), ONE_OWNER),
)

/** Multipart body of a file replace. */
export const AttachmentFileReplaceSchema = v.strictObject({ file: AttachmentFileSchema })

export const AttachmentUpdateSchema = v.strictObject({
	description: NullableDescriptionSchema,
})

export type AttachmentUpdate = v.InferOutput<typeof AttachmentUpdateSchema>

/** Attachment row on the wire (the image itself is `GET /attachments/:id/file`). */
export interface AttachmentJson {
	id: number
	/**
	 * Owner: one of `site_id` / `location_id` / `rack_id`, or `tenant_id` for a
	 * customer logo; none is set for the MSP logo.
	 */
	site_id: number | null
	location_id: number | null
	rack_id: number | null
	tenant_id: number | null
	/** Original file name. */
	filename: string
	mime: AttachmentMime
	size_bytes: number
	width_px: number
	height_px: number
	/** Random per stored file, so it changes on replace and doubles as a cache key. */
	storage_key: string
	description: string | null
	/** Unix seconds. */
	created_at: number
	created_by: number | null
}

// ---------------------------------------------------------------------------
// Floor plans: markers, outlets, links and delete impact
// ---------------------------------------------------------------------------

/** What a marker places: exactly one of a rack, device, outlet port or jack. */
const PlacementTargetEntries = {
	rack_id: v.optional(IdSchema, undefined),
	device_id: v.optional(IdSchema, undefined),
	interface_id: v.optional(IdSchema, undefined),
	jack_id: v.optional(IdSchema, undefined),
}

function placesOneObject(placement: {
	rack_id?: number
	device_id?: number
	interface_id?: number
	jack_id?: number
}): boolean {
	return (
		[placement.rack_id, placement.device_id, placement.interface_id, placement.jack_id].filter(
			(id) => id !== undefined,
		).length === 1
	)
}

const PLACES_ONE_OBJECT = 'Exactly one of rack, device, port or jack is required'

/** One rear port of an outlet. */
export interface FloorplanOutletPortJson {
	id: number
	/** Port name on the panel (`12`). */
	name: string
	/** Connector kind (`8p8c`, `lc`, …): copper or fiber. */
	kind: string
	connected: boolean
}

/**
 * Outlet on a floor plan: a patch-panel rear port, or a jack of several,
 * with its panel and whether it is cabled.
 */
export interface FloorplanPortJson {
	/** The panel device. */
	device_id: number
	device_name: string
	/** Port name on the panel (`12`), or the jack's name. */
	name: string
	/** Some port of the outlet is cabled. */
	connected: boolean
	/** The outlet's ports in port order: one, or those of the jack. */
	ports: FloorplanOutletPortJson[]
}

/**
 * `?confirm=floorplan` on `DELETE /sites/:id` and `/locations/:id`: also
 * delete when the owner's floor plan has content.
 * `?confirm=contents` on `DELETE /sites/:id` and `/tenants/:id`: also delete
 * the contained rows (`DeleteContentsJson`) and their floor plans.
 */
export const DeleteQuerySchema = v.object({
	confirm: v.optional(v.picklist(['floorplan', 'contents']), undefined),
})

export type DeleteQuery = v.InferOutput<typeof DeleteQuerySchema>

/** Floor-plan data a delete would remove (the 409 body's `floorplan`). */
export interface FloorplanImpactJson {
	/** Floor plans with walls or markers that go with the deleted objects. */
	drawings: number
}

/** Contained rows a site or tenant delete takes with it (the 409 body's `contents`). */
export interface DeleteContentsJson {
	sites: number
	site_groups: number
	locations: number
}

/**
 * 409 body of a delete that needs confirming: `?confirm=contents` when it
 * carries `contents`, else `?confirm=floorplan`.
 */
export interface DeleteImpactErrorJson {
	error: string
	floorplan: FloorplanImpactJson
	contents?: DeleteContentsJson
}

/** 409 body of a floor-plan save whose `base_updated_at` is outdated. */
export interface StaleDrawingErrorJson {
	error: string
	stale: {
		/** The plan's current `updated_at`. */
		updated_at: number
		/** Who saved that state, when known. */
		updated_by?: string
	}
}

/**
 * `GET /floorplan-drawings/links?location=|rack=|device=|interface=`: the
 * plan placing the rack, device or outlet port (itself or through its
 * jack), or the plans whose rooms or desks link to the location. Plans
 * whose owner the requester cannot see are left out.
 */
export const FloorplanLinksQuerySchema = v.pipe(
	v.object({
		location: OptionalIdEntry,
		rack: OptionalIdEntry,
		device: OptionalIdEntry,
		interface: OptionalIdEntry,
	}),
	v.check(
		(q) =>
			[q.location, q.rack, q.device, q.interface].filter((id) => id !== undefined).length ===
			1,
		'Exactly one of location, rack, device or interface is required',
	),
)

export type FloorplanLinksQuery = v.InferOutput<typeof FloorplanLinksQuerySchema>

/**
 * `GET /floorplan-drawings/outlets?device=`: placed outlets of a device. For
 * a patch panel its own placed rear ports; for any other device the placed
 * rear ports its ports are cabled to.
 */
export const FloorplanOutletsQuerySchema = v.object({ device: IdSchema })

/** One placed outlet seen from a device (`FloorplanOutletsQuerySchema`). */
export interface FloorplanOutletJson {
	/** The device's port: the rear port itself on a panel, else the port cabled to it. */
	local_interface_id: number
	/** The rear port: placed itself, or through its jack. */
	interface_id: number
	/** The placed outlet: the port, or its jack. */
	port: FloorplanPortJson
	drawing_id: number
	/** Owner of the plan: exactly one of `site_id` / `location_id` is set. */
	site_id: number | null
	location_id: number | null
	owner_name: string
}

/** Floor plan referencing an object, identified by its owner. */
export interface FloorplanLinkJson {
	drawing_id: number
	/** Owner of the plan: exactly one of `site_id` / `location_id` is set. */
	site_id: number | null
	location_id: number | null
	owner_name: string
}

/**
 * `GET /floorplan-drawings/:id/candidates`: racks, devices and outlets the
 * editor may place on this plan. They lie in the owner's scope (its site,
 * or the location and its descendants), are visible to the requester and
 * are not placed on another plan. Those already on this plan are included.
 * Devices in a rack (`devices.rack_id` set) are never candidates: the rack
 * view manages them. A legacy marker of one stays on the plan until removed.
 */
export interface FloorplanCandidateJson {
	/** Exactly one of `rack_id` / `device_id` / `interface_id` / `jack_id` is set. */
	rack_id: number | null
	device_id: number | null
	/** Unplaced single-position rear port of a patch panel in the owner's site, in no jack. */
	interface_id: number | null
	/** Unplaced jack of such ports. */
	jack_id: number | null
	port: FloorplanPortJson | null
	/** Rack or device name; `PP-A 12` for an outlet. */
	name: string
	/** Device status; `null` for a rack. */
	status: string | null
	/** Icon of the device's role; `null` for a rack or a role without one. */
	role_icon: DeviceRoleIcon | null
	/** Location of the object, for grouping in the palette; `null` directly on the site. */
	location_id: number | null
	location_name: string | null
}

/**
 * `GET /floorplan-drawings?search=&page=&limit=&site=&tenant=&tenant_group=`:
 * the floor plans, filtered by their owner's site and tenant and searched by
 * owner or site name.
 */
export const FloorplanListQuerySchema = v.object({
	...ListQueryEntries,
	/** Plans of this site and of its locations. */
	site: OptionalIdEntry,
	tenant: OptionalIdEntry,
	tenant_group: OptionalIdEntry,
	/** Default: by site, then owner name. */
	sort: v.optional(v.picklist(['owner', 'type', 'site', 'tenant']), 'site'),
	order: v.optional(v.picklist(['asc', 'desc']), 'asc'),
})

export type FloorplanListQuery = v.InferOutput<typeof FloorplanListQuerySchema>

// ---------------------------------------------------------------------------
// Drawn floor plans: walls, doors, windows, stairs and markers drawn on a sheet
// in centimeters, optionally over a reference image
// ---------------------------------------------------------------------------

/** Most items of a kind on one drawn plan, where editor bulk actions add them. */
export const MAX_DRAWING_ITEMS = {
	pillars: 2000,
	partitions: 2000,
	stairs: 500,
	desks: 2000,
	desk_groups: 1000,
}

/** Largest sheet side and coordinate of a drawn plan: 1 km. */
export const MAX_DRAWING_CM = 100_000

/** Default sheet of a new drawn plan: 20 m × 15 m. */
export const DEFAULT_DRAWING_SIZE = { width: 2000, height: 1500 } as const

/** Position on a drawn plan's sheet in centimeters, from its top-left corner. */
const DrawingCoordSchema = v.pipe(
	v.number('Coordinate must be a number'),
	v.minValue(0, 'Coordinate must lie on the sheet'),
	v.maxValue(MAX_DRAWING_CM, 'Coordinate must lie on the sheet'),
)

const DrawingPointSchema = v.tuple([DrawingCoordSchema, DrawingCoordSchema])

const SheetSideSchema = v.pipe(
	v.number('Sheet size must be a number'),
	v.minValue(100, 'The sheet must be at least 1 m wide and high'),
	v.maxValue(MAX_DRAWING_CM, 'The sheet must be at most 1 km wide and high'),
)

/** Highest anything stands or hangs above the floor of a drawn plan, cm. */
export const MAX_DRAWING_HEIGHT = 2000

/** A height or elevation above the floor, cm; `min` is the lowest allowed. */
function heightSchema(
	what: string,
	min: number,
): v.SchemaWithPipe<
	readonly [
		v.NumberSchema<string>,
		v.MinValueAction<number, number, string>,
		v.MaxValueAction<number, number, string>,
	]
> {
	return v.pipe(
		v.number(`${what} must be a number`),
		v.minValue(min, `${what} is at least ${min} cm`),
		v.maxValue(MAX_DRAWING_HEIGHT, `${what} is at most ${MAX_DRAWING_HEIGHT} cm`),
	)
}

/**
 * Default mounting height of a new marker, cm: racks stand on the floor,
 * outlets sit in the lower installation zone (DIN 18015-3).
 */
export const DEFAULT_MARKER_ELEVATION = { rack: 0, device: 120, outlet: 30 } as const

/** The default mounting height of a marker of `placement`'s kind, cm. */
export function defaultMarkerElevation(placement: {
	rack_id?: number | null
	device_id?: number | null
}): number {
	if (placement.rack_id !== undefined && placement.rack_id !== null) {
		return DEFAULT_MARKER_ELEVATION.rack
	}
	return placement.device_id !== undefined && placement.device_id !== null
		? DEFAULT_MARKER_ELEVATION.device
		: DEFAULT_MARKER_ELEVATION.outlet
}

/**
 * Rack, device or outlet marker on a drawn plan, at a position in cm, and
 * mounted `elevation` cm above the floor (a rack's base, a device's or
 * outlet's center); missing, it takes its kind's default.
 */
const DrawingPlacementInputSchema = v.pipe(
	v.strictObject({
		...PlacementTargetEntries,
		x: DrawingCoordSchema,
		y: DrawingCoordSchema,
		elevation: v.optional(heightSchema('Mounting height', 0), undefined),
	}),
	v.check((placement) => placesOneObject(placement), PLACES_ONE_OBJECT),
	v.transform((placement) => ({
		...placement,
		elevation: placement.elevation ?? defaultMarkerElevation(placement),
	})),
)

/** Thinnest and thickest wall, cm. */
export const MIN_WALL_THICKNESS = 1
export const MAX_WALL_THICKNESS = 200

/** Lowest wall, cm. */
export const MIN_WALL_HEIGHT = 10

/** Default height of a new wall, cm: the usual clear room height of 2.50 m. */
export const DEFAULT_WALL_HEIGHT = 250

/** Usual storey height, floor to floor, cm: the room height and the floor slab. */
export const DEFAULT_STOREY_HEIGHT = 275

/**
 * A straight wall from `a` to `b` (cm) with its thickness (cm), centered on
 * the line, and `height` cm high.
 */
export const FloorplanWallSchema = v.pipe(
	v.strictObject({
		a: DrawingPointSchema,
		b: DrawingPointSchema,
		thickness: v.pipe(
			v.number('Wall thickness must be a number'),
			v.minValue(MIN_WALL_THICKNESS, `Walls are at least ${MIN_WALL_THICKNESS} cm thick`),
			v.maxValue(MAX_WALL_THICKNESS, `Walls are at most ${MAX_WALL_THICKNESS} cm thick`),
		),
		height: v.optional(heightSchema('Wall height', MIN_WALL_HEIGHT), DEFAULT_WALL_HEIGHT),
	}),
	v.check((wall) => wall.a[0] !== wall.b[0] || wall.a[1] !== wall.b[1], 'A wall needs a length'),
)

export type FloorplanWall = v.InferOutput<typeof FloorplanWallSchema>

export const OPENING_KINDS = ['door', 'sliding_door', 'window'] as const

export type OpeningKind = (typeof OPENING_KINDS)[number]

/** Narrowest and widest door or window, cm. */
export const MIN_OPENING_WIDTH = 10
export const MAX_OPENING_WIDTH = 2000

/** Lowest door or window, cm. */
export const MIN_OPENING_HEIGHT = 10

/**
 * Default sill (bottom above the floor) and height of a new door, sliding
 * door and window, cm: the 2010 mm rough opening of a standard door (DIN
 * 18101), a window 1260 mm high above a 90 cm parapet.
 */
export const DEFAULT_OPENING_HEIGHT: Record<OpeningKind, { sill: number; height: number }> = {
	door: { sill: 0, height: 201 },
	sliding_door: { sill: 0, height: 201 },
	window: { sill: 90, height: 126 },
}

/**
 * Door or window in a wall (`wall` is its index in `walls`): centered
 * `offset` cm from the wall's start `a`, `width` cm wide. Seen from `a` to
 * `b`, a door hinges at the end of the opening facing `hinge` and swings to
 * `side`; a sliding door runs along the wall's `side` face and slides open
 * toward `hinge`. A window ignores both. The opening starts `sill` cm above
 * the floor and is `height` cm high (missing, its kind's default); above it
 * the wall closes again.
 */
export const FloorplanOpeningSchema = v.pipe(
	v.strictObject({
		wall: v.pipe(v.number(), v.integer(), v.minValue(0)),
		kind: v.picklist(OPENING_KINDS),
		offset: v.pipe(v.number('Offset must be a number'), v.minValue(0)),
		width: v.pipe(
			v.number('Width must be a number'),
			v.minValue(
				MIN_OPENING_WIDTH,
				`Doors and windows are at least ${MIN_OPENING_WIDTH} cm wide`,
			),
			v.maxValue(
				MAX_OPENING_WIDTH,
				`Doors and windows are at most ${MAX_OPENING_WIDTH} cm wide`,
			),
		),
		hinge: v.picklist(['start', 'end']),
		side: v.picklist(['left', 'right']),
		sill: v.optional(heightSchema('Sill height', 0), undefined),
		height: v.optional(heightSchema('Door and window height', MIN_OPENING_HEIGHT), undefined),
	}),
	v.transform((opening) => ({
		...opening,
		sill: opening.sill ?? DEFAULT_OPENING_HEIGHT[opening.kind].sill,
		height: opening.height ?? DEFAULT_OPENING_HEIGHT[opening.kind].height,
	})),
)

export type FloorplanOpening = v.InferOutput<typeof FloorplanOpeningSchema>

/** A point on a wall (`wall` is its index in `walls`), `offset` cm along it from its start `a`. */
export const FloorplanWallAnchorSchema = v.strictObject({
	wall: v.pipe(v.number(), v.integer(), v.minValue(0)),
	offset: v.pipe(v.number('Offset must be a number'), v.minValue(0)),
})

export type FloorplanWallAnchor = v.InferOutput<typeof FloorplanWallAnchorSchema>

/**
 * Sliding door between two walls, not set into one: it closes the gap from
 * `a` on one wall to `b` on another and follows both. Seen from `a` to `b`
 * it runs along its `side` and slides open toward `hinge`, like a sliding
 * door in a wall. It is `height` cm high (missing, a door's default).
 */
export const FloorplanSpanDoorSchema = v.pipe(
	v.strictObject({
		a: FloorplanWallAnchorSchema,
		b: FloorplanWallAnchorSchema,
		hinge: v.picklist(['start', 'end']),
		side: v.picklist(['left', 'right']),
		height: v.optional(
			heightSchema('Door height', MIN_OPENING_HEIGHT),
			DEFAULT_OPENING_HEIGHT.sliding_door.height,
		),
	}),
	v.check((door) => door.a.wall !== door.b.wall, 'A sliding door joins two different walls'),
)

export type FloorplanSpanDoor = v.InferOutput<typeof FloorplanSpanDoorSchema>

/** Narrowest and widest stairs, cm. */
export const MIN_STAIR_WIDTH = 30
export const MAX_STAIR_WIDTH = 1000

/** Fewest and most steps of one flight of stairs. */
export const MIN_STAIR_STEPS = 2
export const MAX_STAIR_STEPS = 100

/** Lowest rise of a flight of stairs, cm. */
export const MIN_STAIR_RISE = 10

/** Usual rise of one step, cm (17/29 stairs, DIN 18065). */
export const STAIR_RISER = 17

/** Default rise of a new flight of `steps` steps, cm: usual steps, a storey at most. */
export function defaultStairRise(steps: number): number {
	return Math.min(steps * STAIR_RISER, DEFAULT_STOREY_HEIGHT)
}

/** Most landings of one flight of stairs. */
export const MAX_STAIR_TURNS = 8

/**
 * Stairs from `a` (their foot) up to `b` (their head), cm, along the line
 * through `turns` (missing, none: a straight flight), `width` cm wide and
 * centered on that line. Each turn is a landing that joins two flights
 * (two turns a stair width apart make the half landing of U-shaped stairs).
 * The flights share `steps` treads, climbing `rise` cm in all (missing,
 * usual steps up to a storey).
 */
export const FloorplanStairSchema = v.pipe(
	v.strictObject({
		a: DrawingPointSchema,
		b: DrawingPointSchema,
		width: v.pipe(
			v.number('Stair width must be a number'),
			v.minValue(MIN_STAIR_WIDTH, `Stairs are at least ${MIN_STAIR_WIDTH} cm wide`),
			v.maxValue(MAX_STAIR_WIDTH, `Stairs are at most ${MAX_STAIR_WIDTH} cm wide`),
		),
		steps: v.pipe(
			v.number('Steps must be a number'),
			v.integer('Steps must be a whole number'),
			v.minValue(MIN_STAIR_STEPS, `Stairs have at least ${MIN_STAIR_STEPS} steps`),
			v.maxValue(MAX_STAIR_STEPS, `Stairs have at most ${MAX_STAIR_STEPS} steps`),
		),
		rise: v.optional(heightSchema('The rise of stairs', MIN_STAIR_RISE), undefined),
		turns: v.optional(
			v.pipe(
				v.array(DrawingPointSchema),
				v.maxLength(MAX_STAIR_TURNS, `Stairs have at most ${MAX_STAIR_TURNS} landings`),
			),
			[],
		),
	}),
	v.check((stair) => {
		const path = [stair.a, ...stair.turns, stair.b]
		return path.slice(1).every((p, i) => p[0] !== path[i]?.[0] || p[1] !== path[i]?.[1])
	}, 'Each flight of stairs needs a length'),
	v.transform((stair) => ({ ...stair, rise: stair.rise ?? defaultStairRise(stair.steps) })),
)

export type FloorplanStair = v.InferOutput<typeof FloorplanStairSchema>

/** A location a drawn desk, room or cable tray links to; missing for a plain drawing. */
const LinkedLocationEntry = v.optional(IdSchema, undefined)

/** Narrowest and widest cable tray, cm. */
export const MIN_TRAY_WIDTH = 5
export const MAX_TRAY_WIDTH = 200

/** Default mounting height of a new cable tray (its bottom), cm: 20 cm below a 2.50 m ceiling. */
export const DEFAULT_TRAY_ELEVATION = 230

/**
 * A straight run of cable tray from `a` to `b` (cm), `width` cm wide and
 * centered on that line, its bottom `elevation` cm above the floor (0 lies
 * on the floor). Runs meeting at an end form bends and junctions, like walls.
 * It may link to a location of any type, the area it serves.
 */
export const FloorplanTraySchema = v.pipe(
	v.strictObject({
		a: DrawingPointSchema,
		b: DrawingPointSchema,
		width: v.pipe(
			v.number('Tray width must be a number'),
			v.minValue(MIN_TRAY_WIDTH, `Cable trays are at least ${MIN_TRAY_WIDTH} cm wide`),
			v.maxValue(MAX_TRAY_WIDTH, `Cable trays are at most ${MAX_TRAY_WIDTH} cm wide`),
		),
		elevation: v.optional(heightSchema('Cable tray height', 0), DEFAULT_TRAY_ELEVATION),
		location_id: LinkedLocationEntry,
	}),
	v.check(
		(tray) => tray.a[0] !== tray.b[0] || tray.a[1] !== tray.b[1],
		'A cable tray needs a length',
	),
)

export type FloorplanTray = v.InferOutput<typeof FloorplanTraySchema>

/** Smallest and largest side (or diameter) of a pillar, cm. */
export const MIN_PILLAR_SIDE = 5
export const MAX_PILLAR_SIDE = 500

export const PILLAR_SHAPES = ['rect', 'round'] as const

export type PillarShape = (typeof PILLAR_SHAPES)[number]

const PillarSideSchema = v.pipe(
	v.number('Pillar size must be a number'),
	v.minValue(MIN_PILLAR_SIDE, `Pillars are at least ${MIN_PILLAR_SIDE} cm across`),
	v.maxValue(MAX_PILLAR_SIDE, `Pillars are at most ${MAX_PILLAR_SIDE} cm across`),
)

/**
 * A pillar (column) standing at `center` (cm): a `width` × `depth` cm
 * rectangle, or a round one (`width` across, `depth` the same), turned
 * `rotation` degrees clockwise, `height` cm high (missing, a room high).
 */
export const FloorplanPillarSchema = v.strictObject({
	center: DrawingPointSchema,
	shape: v.picklist(PILLAR_SHAPES),
	width: PillarSideSchema,
	depth: PillarSideSchema,
	rotation: v.pipe(
		v.number('Rotation must be a number'),
		v.minValue(0, 'Rotation is at least 0°'),
		v.maxValue(360, 'Rotation is at most 360°'),
	),
	height: v.optional(heightSchema('Pillar height', MIN_WALL_HEIGHT), DEFAULT_WALL_HEIGHT),
})

export type FloorplanPillar = v.InferOutput<typeof FloorplanPillarSchema>

/** Thinnest and thickest room divider, cm. */
export const MIN_PARTITION_THICKNESS = 1
export const MAX_PARTITION_THICKNESS = 50

/** Lowest room divider, and the default height of a new one, cm: an office partition screen. */
export const MIN_PARTITION_HEIGHT = 10
export const DEFAULT_PARTITION_HEIGHT = 160

/**
 * A straight room divider (a partition screen, shelf or glass partition
 * that does not reach the ceiling) from `a` to `b` (cm), `thickness` cm
 * thick and centered on that line, `height` cm high. Dividers meeting at
 * an end form corners, like walls, but take no doors or windows.
 */
export const FloorplanPartitionSchema = v.pipe(
	v.strictObject({
		a: DrawingPointSchema,
		b: DrawingPointSchema,
		thickness: v.pipe(
			v.number('Divider thickness must be a number'),
			v.minValue(
				MIN_PARTITION_THICKNESS,
				`Room dividers are at least ${MIN_PARTITION_THICKNESS} cm thick`,
			),
			v.maxValue(
				MAX_PARTITION_THICKNESS,
				`Room dividers are at most ${MAX_PARTITION_THICKNESS} cm thick`,
			),
		),
		height: v.optional(
			heightSchema('Room divider height', MIN_PARTITION_HEIGHT),
			DEFAULT_PARTITION_HEIGHT,
		),
	}),
	v.check(
		(partition) => partition.a[0] !== partition.b[0] || partition.a[1] !== partition.b[1],
		'A room divider needs a length',
	),
)

export type FloorplanPartition = v.InferOutput<typeof FloorplanPartitionSchema>

/** Shallowest and deepest desk, cm. */
export const MIN_DESK_DEPTH = 20
export const MAX_DESK_DEPTH = 500

/** Lowest and highest desk top, and the default of a new desk (DIN EN 527-1), cm. */
export const MIN_DESK_HEIGHT = 20
export const MAX_DESK_HEIGHT = 200
export const DEFAULT_DESK_HEIGHT = 74

const DeskHeightSchema = v.optional(
	v.pipe(
		v.number('Desk height must be a number'),
		v.minValue(MIN_DESK_HEIGHT, `Desks are at least ${MIN_DESK_HEIGHT} cm high`),
		v.maxValue(MAX_DESK_HEIGHT, `Desks are at most ${MAX_DESK_HEIGHT} cm high`),
	),
	DEFAULT_DESK_HEIGHT,
)

/**
 * A rectangular desk: its back edge from `a` to `b` (cm) and `depth` cm
 * toward the left of `a`→`b` (on screen, y down), its top `height` cm above
 * the floor.
 */
export const FloorplanDeskSchema = v.pipe(
	v.strictObject({
		a: DrawingPointSchema,
		b: DrawingPointSchema,
		depth: v.pipe(
			v.number('Desk depth must be a number'),
			v.minValue(MIN_DESK_DEPTH, `Desks are at least ${MIN_DESK_DEPTH} cm deep`),
			v.maxValue(MAX_DESK_DEPTH, `Desks are at most ${MAX_DESK_DEPTH} cm deep`),
		),
		height: DeskHeightSchema,
		location_id: LinkedLocationEntry,
	}),
	v.check((desk) => desk.a[0] !== desk.b[0] || desk.a[1] !== desk.b[1], 'A desk needs a length'),
)

export type FloorplanDesk = v.InferOutput<typeof FloorplanDeskSchema>

/** Shortest and longest divider of a desk group, cm. */
export const MIN_DESK_GROUP_ARM = 30
export const MAX_DESK_GROUP_ARM = 400

/** Deepest desk group, center to the front corners, cm. */
export const MAX_DESK_GROUP_DEPTH = 800

/**
 * Half the width of the front edge of each desk of a desk group with
 * dividers `arm` cm long, its front corners `depth` cm from the center; not
 * positive when the sides would cross. Each side leaves its divider's outer
 * end at a right angle, so neighboring desks' sides line up.
 */
export function deskGroupFrontHalf(arm: number, depth: number): number {
	const side = ((depth - arm / 2) * 2) / Math.sqrt(3)
	return (arm * Math.sqrt(3)) / 2 - side / 2
}

/** A desk of a desk group links to a location by id, or not (`null`). */
const DeskGroupLinkSchema = v.nullable(IdSchema)

/**
 * Three desks around a center (cm), 120° apart, split by three dividers
 * `arm` cm long. Each desk reaches `depth` cm from the center to its front
 * corners; its front edge curves `curve` cm in toward the center. At
 * `rotation` 0° the first desk faces down and a divider points up; the
 * others follow clockwise. The desk tops lie `height` cm above the floor.
 * `location_ids` holds each desk's link.
 */
export const FloorplanDeskGroupSchema = v.pipe(
	v.strictObject({
		center: DrawingPointSchema,
		rotation: v.pipe(
			v.number('Rotation must be a number'),
			v.minValue(0, 'Rotation is at least 0°'),
			v.maxValue(360, 'Rotation is at most 360°'),
		),
		arm: v.pipe(
			v.number('Divider length must be a number'),
			v.minValue(MIN_DESK_GROUP_ARM, `Dividers are at least ${MIN_DESK_GROUP_ARM} cm long`),
			v.maxValue(MAX_DESK_GROUP_ARM, `Dividers are at most ${MAX_DESK_GROUP_ARM} cm long`),
		),
		depth: v.pipe(
			v.number('Desk depth must be a number'),
			v.minValue(MIN_DESK_DEPTH, `Desks are at least ${MIN_DESK_DEPTH} cm deep`),
			v.maxValue(
				MAX_DESK_GROUP_DEPTH,
				`Desk groups are at most ${MAX_DESK_GROUP_DEPTH} cm deep`,
			),
		),
		curve: v.pipe(v.number('Front curve must be a number'), v.minValue(0)),
		height: DeskHeightSchema,
		location_ids: v.tuple([DeskGroupLinkSchema, DeskGroupLinkSchema, DeskGroupLinkSchema]),
	}),
	v.check(
		(group) => group.depth > group.arm / 2 && deskGroupFrontHalf(group.arm, group.depth) > 0,
		"A desk group's depth must be more than half and less than twice its divider length",
	),
	v.check(
		(group) =>
			group.curve <=
			Math.min(deskGroupFrontHalf(group.arm, group.depth), group.depth - group.arm / 2),
		'The front curve is too deep for this desk group',
	),
)

export type FloorplanDeskGroup = v.InferOutput<typeof FloorplanDeskGroupSchema>

/** Most corners of a drawn room. */
export const MAX_ROOM_POINTS = 200

/**
 * A room: a polygon of at least three corners (cm), optionally linked to a
 * location, whose name labels it.
 */
export const FloorplanRoomSchema = v.strictObject({
	points: v.pipe(
		v.array(DrawingPointSchema),
		v.minLength(3, 'A room needs at least 3 corners'),
		v.maxLength(MAX_ROOM_POINTS, `A room has at most ${MAX_ROOM_POINTS} corners`),
	),
	location_id: LinkedLocationEntry,
})

export type FloorplanRoom = v.InferOutput<typeof FloorplanRoomSchema>

/** A location a desk, room or cable tray of a drawn plan links to, or may link to. */
export interface FloorplanLinkLocationJson {
	id: number
	name: string
	type: LocationType
	parent_id: number | null
}

/**
 * Reference image under a drawn plan: an image attachment of the same
 * owner, its top-left corner at (`x`, `y`) cm (it may stick out of the
 * sheet) and `width` cm wide; the height follows from its aspect ratio.
 */
export const FloorplanReferenceSchema = v.strictObject({
	attachment_id: IdSchema,
	x: v.pipe(v.number(), v.minValue(-10 * MAX_DRAWING_CM), v.maxValue(MAX_DRAWING_CM)),
	y: v.pipe(v.number(), v.minValue(-10 * MAX_DRAWING_CM), v.maxValue(MAX_DRAWING_CM)),
	width: v.pipe(
		v.number('Image width must be a number'),
		v.minValue(1, 'The image must be at least 1 cm wide'),
		v.maxValue(10 * MAX_DRAWING_CM, 'The image is too wide'),
	),
})

export type FloorplanReference = v.InferOutput<typeof FloorplanReferenceSchema>

const OffsetCoordSchema = v.pipe(
	v.number('Offset must be a number'),
	v.minValue(-MAX_DRAWING_CM, 'The offset is at most 1 km'),
	v.maxValue(MAX_DRAWING_CM, 'The offset is at most 1 km'),
)

/**
 * Where a drawn plan's sheet lies in its building's frame: the building
 * point (cm) of the sheet's top-left corner. Floors of one building share
 * that frame, so a point `p` of one floor lies above or below `p + offset`
 * of the building and `p + offset - other.offset` of another floor.
 */
export const FloorplanOffsetSchema = v.strictObject({
	x: OffsetCoordSchema,
	y: OffsetCoordSchema,
})

export type FloorplanOffset = v.InferOutput<typeof FloorplanOffsetSchema>

/** Length of a wall, cm. */
export function wallLength(wall: Pick<FloorplanWall, 'a' | 'b'>): number {
	return Math.hypot(wall.b[0] - wall.a[0], wall.b[1] - wall.a[1])
}

/** How far a door or window may reach past its wall's ends: rounding slack, cm. */
const OPENING_SLACK = 0.5

/** The point `anchor` names on `wall`. */
export function wallAnchorPoint(
	wall: Pick<FloorplanWall, 'a' | 'b'>,
	anchor: Pick<FloorplanWallAnchor, 'offset'>,
): [number, number] {
	const length = wallLength(wall)
	const t = length > 0 ? Math.min(anchor.offset, length) / length : 0
	return [wall.a[0] + (wall.b[0] - wall.a[0]) * t, wall.a[1] + (wall.b[1] - wall.a[1]) * t]
}

/**
 * `PUT /floorplan-drawings/:id`: the sheet, the reference image and the
 * full set of walls, openings, pillars, room dividers, stairs, cable trays,
 * desks, desk groups, rooms and markers, replaced atomically. Everything lies on the sheet; each opening
 * fits into its wall.
 */
export const FloorplanDrawingPutSchema = v.pipe(
	v.strictObject({
		width: SheetSideSchema,
		height: SheetSideSchema,
		reference: v.optional(v.nullable(FloorplanReferenceSchema), null),
		offset: v.optional(FloorplanOffsetSchema, { x: 0, y: 0 }),
		walls: v.pipe(v.array(FloorplanWallSchema), v.maxLength(2000)),
		openings: v.pipe(v.array(FloorplanOpeningSchema), v.maxLength(2000)),
		span_doors: v.optional(v.pipe(v.array(FloorplanSpanDoorSchema), v.maxLength(2000)), []),
		pillars: v.optional(
			v.pipe(v.array(FloorplanPillarSchema), v.maxLength(MAX_DRAWING_ITEMS.pillars)),
			[],
		),
		partitions: v.optional(
			v.pipe(v.array(FloorplanPartitionSchema), v.maxLength(MAX_DRAWING_ITEMS.partitions)),
			[],
		),
		stairs: v.optional(
			v.pipe(v.array(FloorplanStairSchema), v.maxLength(MAX_DRAWING_ITEMS.stairs)),
			[],
		),
		trays: v.optional(v.pipe(v.array(FloorplanTraySchema), v.maxLength(2000)), []),
		desks: v.optional(
			v.pipe(v.array(FloorplanDeskSchema), v.maxLength(MAX_DRAWING_ITEMS.desks)),
			[],
		),
		desk_groups: v.optional(
			v.pipe(v.array(FloorplanDeskGroupSchema), v.maxLength(MAX_DRAWING_ITEMS.desk_groups)),
			[],
		),
		rooms: v.optional(v.pipe(v.array(FloorplanRoomSchema), v.maxLength(500)), []),
		placements: v.pipe(v.array(DrawingPlacementInputSchema), v.maxLength(2000)),
		// `updated_at` of the loaded plan: refused with 409 (`StaleDrawingErrorJson`)
		// when the plan changed since. Omitted, the save overwrites. Not stored.
		base_updated_at: v.optional(v.pipe(v.number(), v.integer())),
	}),
	v.check(
		(plan) =>
			[
				...plan.walls.flatMap((wall) => [wall.a, wall.b]),
				...plan.pillars.map((pillar) => pillar.center),
				...plan.partitions.flatMap((partition) => [partition.a, partition.b]),
				...plan.stairs.flatMap((stair) => [stair.a, ...stair.turns, stair.b]),
				...plan.trays.flatMap((tray) => [tray.a, tray.b]),
				...plan.desks.flatMap((desk) => [desk.a, desk.b]),
				...plan.desk_groups.map((group) => group.center),
				...plan.rooms.flatMap((room) => room.points),
				...plan.placements.map((p): [number, number] => [p.x, p.y]),
			].every(([x, y]) => x <= plan.width && y <= plan.height),
		'Walls, pillars, dividers, stairs, trays, desks, rooms and markers must lie on the sheet',
	),
	v.check((plan) => {
		return plan.openings.every((opening) => {
			const wall = plan.walls[opening.wall]
			if (!wall) {
				return false
			}
			const half = opening.width / 2
			return (
				opening.offset - half >= -OPENING_SLACK &&
				opening.offset + half <= wallLength(wall) + OPENING_SLACK
			)
		})
	}, 'Each door and window must fit into its wall'),
	v.check((plan) => {
		return plan.span_doors.every((door) => {
			const [wallA, wallB] = [plan.walls[door.a.wall], plan.walls[door.b.wall]]
			if (
				!wallA ||
				!wallB ||
				door.a.offset > wallLength(wallA) + OPENING_SLACK ||
				door.b.offset > wallLength(wallB) + OPENING_SLACK
			) {
				return false
			}
			const [a, b] = [wallAnchorPoint(wallA, door.a), wallAnchorPoint(wallB, door.b)]
			const width = Math.hypot(b[0] - a[0], b[1] - a[1])
			return (
				width >= MIN_OPENING_WIDTH - OPENING_SLACK &&
				width <= MAX_OPENING_WIDTH + OPENING_SLACK
			)
		})
	}, 'Each sliding door between walls must reach from one wall to another'),
)

export type FloorplanDrawingPut = v.InferOutput<typeof FloorplanDrawingPutSchema>

/** `POST /floorplan-drawings`: an empty drawn plan for a site or location. */
export const FloorplanDrawingCreateSchema = v.pipe(
	v.strictObject({
		site_id: v.optional(IdSchema, undefined),
		location_id: v.optional(IdSchema, undefined),
		width: v.optional(SheetSideSchema, DEFAULT_DRAWING_SIZE.width),
		height: v.optional(SheetSideSchema, DEFAULT_DRAWING_SIZE.height),
	}),
	v.check(
		(body) => hasOneOwner(body.site_id, body.location_id),
		'Exactly one of site or location is required',
	),
)

export type FloorplanDrawingCreate = v.InferOutput<typeof FloorplanDrawingCreateSchema>

/** `POST /floorplan-drawings/:id/move`: the site or location the plan moves to. */
export const FloorplanDrawingMoveSchema = v.pipe(
	v.strictObject({
		site_id: v.optional(IdSchema, undefined),
		location_id: v.optional(IdSchema, undefined),
	}),
	v.check(
		(body) => hasOneOwner(body.site_id, body.location_id),
		'Exactly one of site or location is required',
	),
)

export type FloorplanDrawingMove = v.InferOutput<typeof FloorplanDrawingMoveSchema>

/** `GET /floorplan-drawings/owner?site=|location=`: the owner's drawn plan, if any. */
export const FloorplanDrawingOwnerQuerySchema = v.pipe(
	v.object({ site: OptionalIdEntry, location: OptionalIdEntry }),
	v.check((q) => hasOneOwner(q.site, q.location), 'Exactly one of site or location is required'),
)

/**
 * Marker of a drawn plan with its rack, device or outlet resolved for
 * display: its position (`x` / `y`, cm), its mounting height (cm) and, for
 * a rack with a rack type, the rack's height in units.
 */
export interface FloorplanDrawingPlacementJson {
	id: number
	/** Exactly one of `rack_id` / `device_id` / `interface_id` / `jack_id` is set. */
	rack_id: number | null
	device_id: number | null
	interface_id: number | null
	jack_id: number | null
	/** Outlet details; `null` for a rack or device. */
	port: FloorplanPortJson | null
	x: number
	y: number
	elevation: number
	rack_units: number | null
	/** Rack or device name; `PP-A 12` for an outlet. */
	name: string
	/** Device status; `null` for a rack. */
	status: string | null
	/** Icon of the device's role; `null` for a rack or a role without one. */
	role_icon: DeviceRoleIcon | null
}

/**
 * `GET /floorplan-drawings/:id`. Markers whose object lies outside the
 * requester's tenant scope are left out.
 */
export interface FloorplanDrawingJson {
	id: number
	/** Owner: exactly one of `site_id` / `location_id` is set. */
	site_id: number | null
	location_id: number | null
	owner_name: string
	/** Sheet size, cm. */
	width: number
	height: number
	/** The reference image and where it lies; `null` without one. */
	reference: (FloorplanReference & { attachment: AttachmentJson }) | null
	/** Storey of the owning location in the building; `null` when not stacked. */
	level: number | null
	/** Where the sheet lies in the building's frame. */
	offset: FloorplanOffset
	/**
	 * The building whose floors' plans stack with this one: the location the
	 * owner lies in (`location_id`), or for a top-level floor its site
	 * (`location_id` null); `null` for a site's plan or another top-level
	 * location's.
	 */
	building: { location_id: number | null; site_id: number; name: string } | null
	walls: FloorplanWall[]
	openings: FloorplanOpening[]
	span_doors: FloorplanSpanDoor[]
	pillars: FloorplanPillar[]
	partitions: FloorplanPartition[]
	stairs: FloorplanStair[]
	trays: FloorplanTray[]
	desks: FloorplanDesk[]
	desk_groups: FloorplanDeskGroup[]
	rooms: FloorplanRoom[]
	/**
	 * The locations desks, desk groups and rooms link to, as far as they exist and the
	 * requester may see them; a link missing here is kept on save.
	 */
	linked_locations: FloorplanLinkLocationJson[]
	placements: FloorplanDrawingPlacementJson[]
	/** Some markers are outside the requester's scope (a save keeps them). */
	has_hidden_content: boolean
	/** Unix seconds. */
	updated_at: number
}

/**
 * `GET /floorplan-drawings/:id/stack`: the plans of the other floors of the
 * plan's building, lowest storey first (those without a storey last), as
 * far as the requester may see them.
 */
export interface FloorplanStackFloorJson {
	id: number
	location_id: number
	owner_name: string
	level: number | null
	offset: FloorplanOffset
}

/**
 * `GET /floorplan-drawings/:id/occupants`, over the plan and its building's
 * other floors: the employees at the desks of linked rooms and desks (one row
 * per employee and desk; `within` is the desk and its ancestors), the placed
 * outlets located at those desks, and the devices in the placed racks.
 */
export interface FloorplanOccupantsJson {
	employees: {
		id: number
		name: string
		location_id: number
		location_name: string
		within: number[]
	}[]
	outlets: { placement_id: number; location_id: number }[]
	racked_devices: { id: number; name: string; rack_id: number }[]
}

/** `GET /floorplan-drawings/owner`: the owner's drawn plan, or `null`. */
export interface FloorplanDrawingRefJson {
	id: number
}

/** `GET /floorplan-drawings?search=&page=&limit=&tenant=&tenant_group=`. */
export const FloorplanDrawingListQuerySchema: typeof FloorplanListQuerySchema =
	FloorplanListQuerySchema

/** Floor plan row of a site's floor plans tab. */
export interface FloorplanDrawingListJson {
	id: number
	site_id: number | null
	location_id: number | null
	owner_name: string
	location_type: LocationType | null
	/** Storey of a floor's plan, else null. */
	level: number | null
	/** Site of the owner: the site itself or the location's site. */
	owner_site_id: number
	site_name: string
	tenant_id: number | null
	tenant_name: string | null
	walls: number
	placements: number
}

// ---------------------------------------------------------------------------
// Changelog (NetBox-style object change history, read-only)
// ---------------------------------------------------------------------------

export const CHANGE_ACTIONS = ['create', 'update', 'delete'] as const

export const ChangeActionSchema = v.picklist(CHANGE_ACTIONS)

export type ChangeAction = v.InferOutput<typeof ChangeActionSchema>

export const CHANGE_OBJECT_TYPES = [
	'tenant_group',
	'tenant',
	'employee',
	'site_group',
	'site',
	'location',
	'rack',
	'shelf',
	'device',
	'virtual_machine',
	'interface',
	'vm_interface',
	'panel_jack',
	'cable',
	'manufacturer',
	'device_type',
	'rack_type',
	'interface_template',
	'device_role',
	'attachment',
	'floorplan_drawing',
	'priority',
	'service_level',
	'managed_bundle',
	'document_text',
	'restore_plan',
	'document_template',
	'wireless_network',
	'cluster',
	'vlan',
	'subnet',
	'ip_range',
	'ip_reservation',
] as const

export const ChangeObjectTypeSchema = v.picklist(CHANGE_OBJECT_TYPES)

export type ChangeObjectType = v.InferOutput<typeof ChangeObjectTypeSchema>

/** `search` matches the object name or the username. Defaults to newest first. */
export const ChangelogListQuerySchema = v.object({
	...ListQueryEntries,
	action: v.optional(
		v.pipe(CsvListSchema, v.array(ChangeActionSchema), v.transform(emptyAsUndefined)),
		undefined,
	),
	object_type: v.optional(
		v.pipe(CsvListSchema, v.array(ChangeObjectTypeSchema), v.transform(emptyAsUndefined)),
		undefined,
	),
	tenant: OptionalIdEntry,
	tenant_group: OptionalIdEntry,
	sort: v.optional(
		v.picklist(['created_at', 'username', 'action', 'object_type', 'object_repr']),
		'created_at',
	),
	order: v.optional(v.picklist(['asc', 'desc']), 'desc'),
})

export type ChangelogListQuery = v.InferOutput<typeof ChangelogListQuerySchema>

export interface ObjectChangeJson {
	id: number
	/** Unix seconds. */
	created_at: number
	/** Null once the user was deleted, or for changes made by the system. */
	user_id: number | null
	/** Name at the time of the change; empty for system changes. */
	username: string
	action: ChangeAction
	object_type: ChangeObjectType
	object_id: number
	/** Object name at the time of the change. */
	object_repr: string
	/** Tenant of the object; null for catalog data and cross-tenant cables. */
	tenant_id: number | null
	/** Object state before the change; null for creations. */
	prechange_data: Record<string, unknown> | null
	/** Object state after the change; null for deletions. */
	postchange_data: Record<string, unknown> | null
}

/** A change as listed: without the snapshots, which only its detail page needs. */
export type ObjectChangeListItem = Omit<ObjectChangeJson, 'prechange_data' | 'postchange_data'>

// ---------------------------------------------------------------------------
// Notifications: results of background actions (integration syncs, …) that
// someone should verify. Shared by everyone who may act on them, not per user.
// ---------------------------------------------------------------------------

/**
 * What a background action reports:
 * - `auto_linked`: a sync linked conex objects to external ones on its own.
 * - `change_proposed`: an external system proposed changes to an object
 *   (`POST /external/proposals`), for someone with `edit` to apply or drop.
 */
export const NOTIFICATION_KINDS = ['auto_linked', 'change_proposed'] as const

export const NotificationKindSchema = v.picklist(NOTIFICATION_KINDS)

export type NotificationKind = v.InferOutput<typeof NotificationKindSchema>

/** `open` until someone verified it (`done`); done ones can be reopened. */
export const NOTIFICATION_STATES = ['open', 'done'] as const

export const NotificationStateSchema = v.picklist(NOTIFICATION_STATES)

export type NotificationState = v.InferOutput<typeof NotificationStateSchema>

/** Object types a notification can be about. */
export const NOTIFICATION_SUBJECT_TYPES = ['device', 'employee'] as const

export type NotificationSubjectType = (typeof NOTIFICATION_SUBJECT_TYPES)[number]

/** An object a notification is about, named as it was then. */
export interface NotificationSubjectJson {
	type: NotificationSubjectType
	id: number
	name: string
	/** What the action matched or changed it with, e.g. the external name. */
	detail: string | null
}

/** One field change of a `change_proposed` notification, as the proposer put it. */
export interface NotificationChangeJson {
	field: string
	/** Value the proposer saw; null when not given. */
	from: string | null
	/** Proposed value; null = clear it. */
	to: string | null
}

const ProposalTextSchema = v.pipe(v.string(), v.trim(), v.maxLength(1000))

/**
 * `POST /external/proposals` (API token): an external system proposes
 * changes to one conex object. Nothing is applied: the proposal becomes a
 * `change_proposed` notification for users with `edit` on the object's tenant.
 */
export const ChangeProposalSchema = v.strictObject({
	subject: v.strictObject({
		type: v.picklist(NOTIFICATION_SUBJECT_TYPES),
		id: IdSchema,
	}),
	/** One line saying what and why, e.g. "Serial number differs from RMM". */
	title: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200)),
	comment: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(2000)), undefined),
	changes: v.pipe(
		v.array(
			v.strictObject({
				field: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(100)),
				from: v.optional(v.nullable(ProposalTextSchema), null),
				to: v.nullable(ProposalTextSchema),
			}),
		),
		v.minLength(1),
		v.maxLength(50),
	),
})

export type ChangeProposal = v.InferOutput<typeof ChangeProposalSchema>

/** `POST /external/proposals`: the notification that now carries the proposal. */
export interface ChangeProposalResultJson {
	notification_id: number
}

/** `search` matches the subjects' names. Defaults to newest first. */
export const NotificationListQuerySchema = v.object({
	...ListQueryEntries,
	state: v.optional(NotificationStateSchema, undefined),
	kind: v.optional(
		v.pipe(CsvListSchema, v.array(NotificationKindSchema), v.transform(emptyAsUndefined)),
		undefined,
	),
	tenant: OptionalIdListEntry,
	tenant_group: OptionalIdEntry,
	sort: v.optional(v.picklist(['created_at', 'kind', 'state']), 'created_at'),
	order: v.optional(v.picklist(['asc', 'desc']), 'desc'),
})

export type NotificationListQuery = v.InferOutput<typeof NotificationListQuerySchema>

/** `POST /notifications/state`: marks notifications done or reopens them. */
export const NotificationStateUpdateSchema = v.object({
	ids: v.pipe(v.array(IdSchema), v.minLength(1), v.maxLength(200)),
	state: NotificationStateSchema,
})

export type NotificationStateUpdate = v.InferOutput<typeof NotificationStateUpdateSchema>

export interface NotificationJson {
	id: number
	kind: NotificationKind
	/** Unix seconds. */
	created_at: number
	/** Integration that acted; null for conex's own background tasks. */
	provider: IntegrationProvider | null
	/** Tenant the result belongs to; null for shared data (global users only). */
	tenant_id: number | null
	/**
	 * Values for the kind's message, e.g. counts; `change_proposed` carries
	 * `source` (the API token's name), `title` and optionally `comment`.
	 */
	params: Record<string, string | number>
	subjects: NotificationSubjectJson[]
	/** Proposed field changes (`change_proposed`); empty for other kinds. */
	changes: NotificationChangeJson[]
	state: NotificationState
	/** When and by whom it was marked done; null while open. */
	resolved_at: number | null
	resolved_by: string | null
}

/** `GET /notifications/count`: open notifications the requester may see. */
export interface NotificationCountJson {
	open: number
}

/** `POST /notifications/state`: how many notifications changed. */
export interface NotificationStateResultJson {
	updated: number
}

// ---------------------------------------------------------------------------
// P6: global search / CSV import
// ---------------------------------------------------------------------------

/** Global search query: `GET /search?q=`. Empty query returns empty groups. */
export const SearchQuerySchema = v.object({
	q: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(200)), ''),
})

/** JSON body for CSV imports: raw CSV text, parsed row-by-row server-side. */
export const CsvImportBodySchema = v.strictObject({
	csv: v.pipe(v.string(), v.minLength(1), v.maxLength(1_000_000)),
})

/** JSON body for NetBox device-type YAML imports. */
export const YamlImportBodySchema = v.strictObject({
	yaml: v.pipe(v.string(), v.minLength(1), v.maxLength(1_000_000)),
})

/** `POST /device-types/:id/update`: `revision` is the one the reviewed preview was based on. */
export const DeviceTypeUpdateApplySchema = v.strictObject({
	yaml: YamlImportBodySchema.entries.yaml,
	revision: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
})

export type DeviceTypeUpdateApply = v.InferOutput<typeof DeviceTypeUpdateApplySchema>

/**
 * One device CSV row (minimal columns). Device type models and rack/site
 * names resolve to ids server-side; `position_u` arrives as text and
 * coerces through Number.
 */
/**
 * Device status of an import row. Statuses conex no longer has still import
 * from older exports and NetBox: `staged` as `active`, `planned` as `inactive`.
 */
const ImportDeviceStatusSchema = v.pipe(
	v.string(),
	v.trim(),
	v.transform((raw) => (raw === 'staged' ? 'active' : raw === 'planned' ? 'inactive' : raw)),
	DeviceStatusSchema,
)

export const DeviceImportRowSchema = v.object({
	name: NameSchema,
	device_id: DeviceIdSchema,
	device_type_model: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(100)),
	device_role_name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(100)),
	site_name: v.optional(
		v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(100)),
		undefined,
	),
	rack_name: v.optional(
		v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(100)),
		undefined,
	),
	position_u: v.optional(
		v.pipe(
			v.union([v.string(), v.number()]),
			v.transform((raw) => (typeof raw === 'number' ? raw : Number(raw))),
			v.number(),
			v.integer(),
			v.minValue(1),
		),
		undefined,
	),
	status: v.optional(ImportDeviceStatusSchema, 'active'),
})

/** One cable CSV row: device/interface names resolve to ids server-side. */
export const CableImportRowSchema = v.object({
	a_device: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(100)),
	a_interface: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(100)),
	b_device: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(100)),
	b_interface: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(100)),
	/** Port side when the name exists on several sides of a panel (NetBox termination type). */
	a_side: v.optional(PortSideSchema, undefined),
	b_side: v.optional(PortSideSchema, undefined),
	label: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(200)), undefined),
	kind: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(50)), undefined),
	status: v.optional(CableStatusSchema, 'connected'),
})

/** Per-row import outcome: created id or the row's error message. */
export interface ImportRowResult {
	row: number
	ok: boolean
	id: number | null
	error: string | null
	/** Set when the row failed because a device type with this model already exists. */
	existing_device_type?: { id: number; model: string }
}

export interface ImportResponse {
	created: number
	failed: number
	rows: ImportRowResult[]
}

/** `GET /device-types/:id/yaml`: the type as importable YAML. */
export interface DeviceTypeYamlExport {
	yaml: string
}

/** Device-type fields a YAML update can change, with their value as text. */
export const DEVICE_TYPE_UPDATE_FIELDS = [
	'manufacturer',
	'model',
	'u_height',
	'is_full_depth',
	'default_device_role',
	'part_number',
	'spec_url',
	'eol_date',
	'description',
	'comments',
] as const

/** Port fields a YAML update can change, beyond the ones a device syncs. */
export const DEVICE_TYPE_UPDATE_PORT_FIELDS = [
	...TEMPLATE_SYNC_FIELDS,
	'maximum_draw',
	'poe_mode',
	'poe_type',
] as const

export interface DeviceTypeUpdateChange {
	field:
		(typeof DEVICE_TYPE_UPDATE_FIELDS)[number] | (typeof DEVICE_TYPE_UPDATE_PORT_FIELDS)[number]
	from: string | null
	to: string | null
}

/** A port of a device type in an update preview; ports match on side and name. */
export interface DeviceTypeUpdatePort {
	name: string
	side: PortSide | null
	kind: string
}

/**
 * `POST /device-types/:id/update-preview`: what applying the YAML would change.
 * `device_count` devices use the type; port changes reach them by template sync.
 */
export interface DeviceTypeUpdatePreview {
	revision: string
	fields: DeviceTypeUpdateChange[]
	added_ports: DeviceTypeUpdatePort[]
	removed_ports: DeviceTypeUpdatePort[]
	changed_ports: (DeviceTypeUpdatePort & { changes: DeviceTypeUpdateChange[] })[]
	unchanged_ports: number
	device_count: number
}

/**
 * `POST /device-types/:id/ai-update/generate`: the AI's YAML with its preview,
 * or with why the preview refused it (exactly one of the two is set). Nothing
 * is written; applying goes through `POST /device-types/:id/update`.
 */
export interface DeviceTypeAiUpdateJson {
	yaml: string
	preview: DeviceTypeUpdatePreview | null
	preview_error: string | null
	/** Web pages the AI used; empty without web research. */
	sources: AiSourceJson[]
	/** Model that answered. */
	model: string
}

export interface ManufacturerAiChange {
	field: ManufacturerAiField
	from: string | null
	to: string
}

/** A proposed value that failed the field's rules and was left out. */
export interface ManufacturerAiSkipped {
	field: ManufacturerAiField
	/** The rule it broke. */
	reason: string
}

/**
 * `POST /manufacturers/:id/ai-update/generate`: what the AI would change.
 * Nothing is written; `revision` goes back with the apply request.
 */
export interface ManufacturerAiUpdateJson {
	changes: ManufacturerAiChange[]
	skipped: ManufacturerAiSkipped[]
	revision: string
	/** Web pages the AI used; empty without web research. */
	sources: AiSourceJson[]
	/** Model that answered. */
	model: string
}

// ---------------------------------------------------------------------------
// Integrations (TANSS, Octoja, UniFi, Microsoft 365). External systems are
// read-only sources: conex links its tenants/devices/employees to external
// objects and reports where the data disagrees. See `docs/integrations.md`.
// ---------------------------------------------------------------------------

export const INTEGRATION_PROVIDERS = ['tanss', 'octoja', 'unifi', 'm365'] as const

/** `[integrations] mode`: `offline` blocks every integration, `mock` serves captured snapshots. */
export const INTEGRATION_MODES = ['live', 'offline', 'mock'] as const
export type IntegrationMode = (typeof INTEGRATION_MODES)[number]

/** `GET /integrations/mode`: how the server reaches external systems. */
export interface IntegrationModeJson {
	mode: IntegrationMode
}

export const IntegrationProviderSchema = v.picklist(INTEGRATION_PROVIDERS)

export type IntegrationProvider = v.InferOutput<typeof IntegrationProviderSchema>

/** Whether the provider needs an ERP API token besides username and password (TANSS only). */
export function providerNeedsErpToken(provider: IntegrationProvider): boolean {
	return provider === 'tanss'
}

/**
 * Whether the provider logs in with a username (TANSS) or mail address
 * (Octoja). UniFi authenticates with an API key alone: it is stored as the
 * password and the username stays empty.
 */
export function providerNeedsUsername(provider: IntegrationProvider): boolean {
	return provider !== 'unifi' && provider !== 'm365'
}

/** Default base URL prefilled in the setup form; `null` when there is none (self-hosted). */
export function providerDefaultBaseUrl(provider: IntegrationProvider): string | null {
	return provider === 'unifi' ? 'https://api.ui.com' : null
}

const BaseUrlSchema = v.pipe(
	v.string(),
	v.trim(),
	v.url('Must be a URL'),
	v.regex(/^https?:\/\//, 'Must start with http:// or https://'),
	v.maxLength(500),
	v.transform((raw) => raw.replace(/\/+$/, '')),
)

/** Empty for providers without a username (UniFi); required otherwise, checked by the server. */
const IntegrationUsernameSchema = v.optional(v.pipe(v.string(), v.trim(), v.maxLength(200)), '')

const SecretSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(4096))

/**
 * Secret fields per provider: write-only, encrypted at rest and only
 * reported back as set / not set (`IntegrationJson.secrets_set`). Every
 * other body field except `provider` and `enabled` is plain configuration:
 * `base_url` and `username` have columns, the rest is stored in `settings`.
 */
export interface IntegrationSecretFields {
	tanss: readonly ['password', 'erp_token']
	octoja: readonly ['password']
	unifi: readonly ['password']
	m365: readonly ['client_secret']
}

export const INTEGRATION_SECRET_FIELDS: IntegrationSecretFields = {
	tanss: ['password', 'erp_token'],
	octoja: ['password'],
	unifi: ['password'],
	m365: ['client_secret'],
}

/** Entra tenant id (a GUID). */
export const EntraTenantGuidSchema = v.pipe(
	v.string(),
	v.trim(),
	v.toLowerCase(),
	v.regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, 'Must be a GUID'),
)

/** Entra tenant id or one of its domains (`contoso.onmicrosoft.com`). */
const EntraTenantSchema = v.pipe(
	v.string(),
	v.trim(),
	v.toLowerCase(),
	v.regex(
		/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|([a-z0-9-]+\.)+[a-z]{2,})$/,
		'Must be a tenant id or domain',
	),
	v.maxLength(253),
)

/** Application (client) id of the MSP's multi-tenant Entra app. */
const EntraClientIdSchema = v.pipe(
	v.string(),
	v.trim(),
	v.toLowerCase(),
	v.regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, 'Must be a GUID'),
)

/** Expiry date of the client secret (`YYYY-MM-DD`); empty = unknown. */
const SecretExpirySchema = v.union([v.literal(''), CalendarDateSchema])

/**
 * Plain settings of the M365 integration (stored in `integrations.settings`).
 * `home_tenant` is the MSP's own tenant (id or domain), where "Test
 * connection" gets a token.
 */
export const M365SettingsSchema = v.object({
	client_id: EntraClientIdSchema,
	home_tenant: EntraTenantSchema,
	/** Only users with a license (skips shared/room mailboxes and service accounts). */
	licensed_only: v.optional(v.boolean(), true),
	secret_expires: v.optional(SecretExpirySchema, ''),
})

export type M365Settings = v.InferOutput<typeof M365SettingsSchema>

export type IntegrationSecretField<P extends IntegrationProvider = IntegrationProvider> =
	IntegrationSecretFields[P][number]

/**
 * Integration create body, one variant per provider. Saving logs in to the
 * external system first; the row is only stored when the credentials work.
 */
export const IntegrationCreateSchema = v.variant('provider', [
	v.strictObject({
		provider: v.literal('tanss'),
		base_url: BaseUrlSchema,
		username: IntegrationUsernameSchema,
		password: SecretSchema,
		erp_token: SecretSchema,
	}),
	v.strictObject({
		provider: v.literal('octoja'),
		base_url: BaseUrlSchema,
		username: IntegrationUsernameSchema,
		password: SecretSchema,
	}),
	v.strictObject({
		provider: v.literal('unifi'),
		base_url: BaseUrlSchema,
		username: IntegrationUsernameSchema,
		password: SecretSchema,
	}),
	v.strictObject({
		provider: v.literal('m365'),
		client_id: EntraClientIdSchema,
		home_tenant: EntraTenantSchema,
		licensed_only: v.optional(v.boolean(), true),
		secret_expires: v.optional(SecretExpirySchema, ''),
		client_secret: SecretSchema,
	}),
])

/**
 * Integration patch: omitted fields keep the stored values (secrets too).
 * `provider` selects the variant and must match the route.
 */
export const IntegrationUpdateSchema = v.variant('provider', [
	v.strictObject({
		provider: v.literal('tanss'),
		base_url: v.optional(BaseUrlSchema, undefined),
		username: v.optional(IntegrationUsernameSchema, undefined),
		password: v.optional(SecretSchema, undefined),
		erp_token: v.optional(SecretSchema, undefined),
		enabled: v.optional(v.boolean(), undefined),
	}),
	v.strictObject({
		provider: v.literal('octoja'),
		base_url: v.optional(BaseUrlSchema, undefined),
		username: v.optional(IntegrationUsernameSchema, undefined),
		password: v.optional(SecretSchema, undefined),
		enabled: v.optional(v.boolean(), undefined),
	}),
	v.strictObject({
		provider: v.literal('unifi'),
		base_url: v.optional(BaseUrlSchema, undefined),
		username: v.optional(IntegrationUsernameSchema, undefined),
		password: v.optional(SecretSchema, undefined),
		enabled: v.optional(v.boolean(), undefined),
	}),
	v.strictObject({
		provider: v.literal('m365'),
		client_id: v.optional(EntraClientIdSchema, undefined),
		home_tenant: v.optional(EntraTenantSchema, undefined),
		licensed_only: v.optional(v.boolean(), undefined),
		secret_expires: v.optional(SecretExpirySchema, undefined),
		client_secret: v.optional(SecretSchema, undefined),
		enabled: v.optional(v.boolean(), undefined),
	}),
])

/**
 * `PUT /integrations/:provider/device-roles`: the device roles whose devices
 * (and those of their descendant roles) the integration matches. Empty
 * matches no device.
 */
export const IntegrationDeviceRolesSchema = v.strictObject({
	role_ids: v.pipe(v.array(IdSchema), v.maxLength(500)),
})

/**
 * "Test connection" body: the unsaved form values. Missing secrets fall back
 * to the stored ones of an existing integration.
 */
export const IntegrationTestSchema = v.variant('provider', [
	v.strictObject({
		provider: v.literal('tanss'),
		base_url: BaseUrlSchema,
		username: IntegrationUsernameSchema,
		password: v.optional(SecretSchema, undefined),
		erp_token: v.optional(SecretSchema, undefined),
	}),
	v.strictObject({
		provider: v.literal('octoja'),
		base_url: BaseUrlSchema,
		username: IntegrationUsernameSchema,
		password: v.optional(SecretSchema, undefined),
	}),
	v.strictObject({
		provider: v.literal('unifi'),
		base_url: BaseUrlSchema,
		username: IntegrationUsernameSchema,
		password: v.optional(SecretSchema, undefined),
	}),
	v.strictObject({
		provider: v.literal('m365'),
		client_id: EntraClientIdSchema,
		home_tenant: EntraTenantSchema,
		licensed_only: v.optional(v.boolean(), undefined),
		secret_expires: v.optional(SecretExpirySchema, undefined),
		client_secret: v.optional(SecretSchema, undefined),
	}),
])

export type IntegrationCreate = v.InferOutput<typeof IntegrationCreateSchema>
export type IntegrationUpdate = v.InferOutput<typeof IntegrationUpdateSchema>
export type IntegrationTest = v.InferOutput<typeof IntegrationTestSchema>

export const IntegrationParamsSchema = v.object({ provider: IntegrationProviderSchema })

export const IntegrationEntityParamsSchema = v.object({
	provider: IntegrationProviderSchema,
	id: IdSchema,
})

/**
 * conex object an external object is linked to. External tenants link to a
 * `tenant` or, for providers whose `link_level` is `site` (UniFi consoles),
 * to a `site`.
 */
export const LinkEntityTypeSchema = v.picklist([
	'tenant',
	'site',
	'device',
	'virtual_machine',
	'employee',
])

export type LinkEntityType = v.InferOutput<typeof LinkEntityTypeSchema>

export function supportsVmMatching(provider: IntegrationProvider): boolean {
	return provider === 'octoja' || provider === 'tanss'
}

const ExternalIdSchema = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200))

/** Links a conex tenant/site/device/employee to an external object (replaces its old link). */
export const ExternalLinkCreateSchema = v.strictObject({
	entity_type: LinkEntityTypeSchema,
	entity_id: IdSchema,
	external_id: ExternalIdSchema,
})

/** Marks an external object as intentionally absent from conex. */
export const ExternalIgnoreSchema = v.strictObject({
	entity_type: LinkEntityTypeSchema,
	external_id: ExternalIdSchema,
})

/**
 * Marks a conex tenant, site, device or employee as intentionally absent from
 * the external system (suppresses its `tenant_unlinked` / `site_unlinked` /
 * `*_missing_in_external` finding). Stored
 * as an `ignored` link row keyed by the conex entity; see `ignoreLocal` in
 * `server/src/integrations/links.ts` for the synthetic `external_id`.
 */
/** Device mismatch fields that may be accepted as they are (naming differences). */
export const ACCEPTABLE_MISMATCH_FIELDS = ['name', 'manufacturer', 'model'] as const

export type AcceptableMismatchField = (typeof ACCEPTABLE_MISMATCH_FIELDS)[number]

/** Accepted device mismatches of a link: field → the conex and external value accepted. */
export type AcceptedMismatches = Partial<
	Record<AcceptableMismatchField, { local: string | null; remote: string | null }>
>

/** Hides a device mismatch from the report while both values stay unchanged. */
export const ExternalAcceptMismatchSchema = v.strictObject({
	device_id: IdSchema,
	field: v.picklist(ACCEPTABLE_MISMATCH_FIELDS),
	local: v.nullable(v.pipe(v.string(), v.maxLength(1000))),
	remote: v.nullable(v.pipe(v.string(), v.maxLength(1000))),
	/** False takes an earlier acceptance back. */
	accepted: v.optional(v.boolean(), true),
})

export const ExternalIgnoreLocalSchema = v.strictObject({
	entity_type: LinkEntityTypeSchema,
	entity_id: IdSchema,
})

/**
 * Creates conex employees of a tenant from external employees of the
 * company linked to it (resolves `employee_missing_in_conex`) and links
 * each pair.
 */
export const ExternalEmployeeImportSchema = v.strictObject({
	tenant_id: IdSchema,
	external_ids: v.pipe(v.array(ExternalIdSchema), v.minLength(1), v.maxLength(1000)),
})

/**
 * Creates a conex device in the external system (resolves its
 * `device_missing_in_external` finding) and links the two.
 */
export const ExternalDeviceCreateSchema = v.strictObject({
	device_id: IdSchema,
})

/**
 * Creates a conex device (`kind: 'device'`) or a virtual machine on a host
 * device or cluster (exactly one) of the tenant (`kind: 'vm'`) from an external device of an external
 * tenant linked to it (resolves `device_missing_in_conex`) and links the two.
 * Status (and for devices serial and device ID) come from the external device.
 */
export const ExternalDeviceImportSchema = v.variant('kind', [
	v.strictObject({
		kind: v.literal('device'),
		tenant_id: IdSchema,
		external_id: ExternalIdSchema,
		name: NameSchema,
		device_type_id: IdSchema,
		device_role_id: IdSchema,
	}),
	v.pipe(
		v.strictObject({
			kind: v.literal('vm'),
			tenant_id: IdSchema,
			external_id: ExternalIdSchema,
			name: NameSchema,
			host_device_id: NullableIdSchema,
			cluster_id: NullableIdSchema,
			device_role_id: IdSchema,
		}),
		v.check(
			(vm) => (vm.host_device_id == null) !== (vm.cluster_id == null),
			'Provide either host_device_id or cluster_id',
		),
	),
])

/**
 * `POST /integrations/unifi/devices/import-neighbor`: creates the unknown
 * device UniFi sees on a port of the switch `device_id` and cables the two.
 */
export const NeighborImportSchema = v.strictObject({
	device_id: IdSchema,
	/** One-based port number of the switch. */
	port_number: v.pipe(v.number(), v.integer(), v.minValue(1)),
	/** Neighbor the user saw (12 hex digits); refused when the port has another by now. */
	mac: v.pipe(v.string(), v.regex(/^[0-9A-F]{12}$/)),
	name: NameSchema,
	device_type_id: IdSchema,
	device_role_id: IdSchema,
})

export type NeighborImport = v.InferOutput<typeof NeighborImportSchema>

/** Device fields whose conex value can overwrite the external one on a mismatch. */
export const EXTERNAL_PUSH_FIELDS = ['name', 'manufacturer', 'model'] as const

export type ExternalPushField = (typeof EXTERNAL_PUSH_FIELDS)[number]

/** Device fields whose external value can be taken into conex on a mismatch. */
export const EXTERNAL_PULL_FIELDS = ['name', 'serial'] as const

export type ExternalPullField = (typeof EXTERNAL_PULL_FIELDS)[number]

/** Writes one conex field of a linked device to the external system. */
export const ExternalDeviceUpdateSchema = v.strictObject({
	device_id: IdSchema,
	field: v.picklist(EXTERNAL_PUSH_FIELDS),
})

/** Writes the conex enabled state of one port (one-based number) to the external switch. */
export const ExternalPortUpdateSchema = v.strictObject({
	device_id: IdSchema,
	port_number: v.pipe(v.number(), v.integer(), v.minValue(1)),
})

/** Deactivates an external device, whether or not it is linked to conex. */
export const ExternalDeviceDeactivateSchema = v.strictObject({
	external_id: ExternalIdSchema,
})

/** Employee fields whose conex value can overwrite the external one on a mismatch. */
export const EMPLOYEE_PUSH_FIELDS = ['first_name', 'last_name', 'email', 'phone', 'mobile'] as const

export type EmployeePushField = (typeof EMPLOYEE_PUSH_FIELDS)[number]

/** Writes one conex field of a linked employee to the external system. */
export const ExternalEmployeeUpdateSchema = v.strictObject({
	employee_id: IdSchema,
	field: v.picklist(EMPLOYEE_PUSH_FIELDS),
})

/**
 * Assigns a linked external employee to `external_tenant_id` as well, a
 * company linked to one of the conex employee's tenants (resolves an
 * `employee_assignment_mismatch`).
 */
export const ExternalEmployeeAssignSchema = v.strictObject({
	employee_id: IdSchema,
	external_tenant_id: v.pipe(v.string(), v.minLength(1)),
})

/**
 * Creates a conex employee in the external system, under the company linked
 * to its tenant (resolves its `employee_missing_in_external` finding), and
 * links the two.
 */
export const ExternalEmployeeCreateSchema = v.strictObject({
	employee_id: IdSchema,
})

/** Deactivates an external employee, whether or not they are linked to conex. */
export const ExternalEmployeeDeactivateSchema = v.strictObject({
	external_id: ExternalIdSchema,
})

export type ExternalEmployeeImport = v.InferOutput<typeof ExternalEmployeeImportSchema>
export type ExternalDeviceImport = v.InferOutput<typeof ExternalDeviceImportSchema>

export const IntegrationSyncQuerySchema = v.object({
	/** Sync only this tenant's company; omitted = all linked tenants. */
	tenant: OptionalIdEntry,
	/** Bypass the incremental cursor and fetch the complete external list. */
	clean: v.optional(v.literal('true'), undefined),
})

export const ExternalTenantQuerySchema = v.object({
	search: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(200)), ''),
})

export const IntegrationReportQuerySchema = v.object({
	tenant: OptionalIdEntry,
	tenant_group: OptionalIdEntry,
})

/** Link board: tenants or sites (per `link_level`), or the devices/employees of one conex tenant. */
export const LinkBoardQuerySchema = v.object({
	entity_type: v.picklist(['tenant', 'site', 'device', 'employee']),
	/** Device/employee board only: the conex tenant whose objects are shown. */
	tenant: OptionalIdEntry,
})

/** Upload limit per ticket file. */
export const TICKET_FILE_MAX_BYTES = 10 * 1024 * 1024

/** Files per new ticket or comment. */
export const TICKET_FILES_MAX = 10

const TicketFileSchema = v.pipe(
	v.file(),
	v.maxSize(TICKET_FILE_MAX_BYTES, 'File is larger than 10 MB'),
)

/** File parts of a multipart ticket form; none by default. */
const TicketFilesEntry = v.optional(
	v.pipe(
		// One file arrives as a single value, several as an array.
		v.union([TicketFileSchema, v.array(TicketFileSchema)]),
		v.transform((files) => (Array.isArray(files) ? files : [files])),
		v.maxLength(TICKET_FILES_MAX, `At most ${TICKET_FILES_MAX} files`),
	),
	[],
)

/** Characters of a ticket description or comment. */
export const TICKET_CONTENT_MAX = 10000

/**
 * New ticket in the external system for a linked tenant (company), optionally
 * attached to one of its linked devices and reported by one of its linked
 * employees. The priority is set as the external tag of the same name
 * (TANSS); the form preselects the lowest one. Sent as multipart form (ids
 * arrive as strings) so files can be attached; any file type.
 */
export const TicketCreateSchema = v.strictObject({
	tenant_id: IdSchema,
	device_id: v.optional(IdSchema, undefined),
	employee_id: v.optional(IdSchema, undefined),
	priority_id: v.optional(IdSchema, undefined),
	title: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200)),
	content: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(TICKET_CONTENT_MAX)), ''),
	files: TicketFilesEntry,
})

export type TicketCreate = v.InferOutput<typeof TicketCreateSchema>

/** Addition to an external ticket: a comment, files or both. Multipart like `TicketCreateSchema`. */
export const TicketCommentCreateSchema = v.pipe(
	v.strictObject({
		content: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(TICKET_CONTENT_MAX)), ''),
		files: TicketFilesEntry,
	}),
	v.check(
		(input) => input.content !== '' || input.files.length > 0,
		'A comment or a file is required',
	),
)

export type TicketCommentCreate = v.InferOutput<typeof TicketCommentCreateSchema>

/** What was added to the ticket; `warnings` name files that were not stored. */
export interface TicketCommentCreated {
	warnings: TicketWarning[]
}

/**
 * Part of a ticket that could not be added after the ticket itself was
 * created; `message` is the external system's error.
 */
export interface TicketWarning {
	part: 'priority' | 'files'
	message: string
}

/**
 * Created external ticket. Non-empty `warnings` mean it exists but lacks
 * those parts; creating it again would open a duplicate.
 */
export interface TicketCreated {
	id: number
	warnings: TicketWarning[]
}

/** Open tickets of one tenant; scoped users always get their own tenant. */
export const TicketListQuerySchema = v.object({
	tenant: OptionalIdEntry,
})

/** Open ticket in the external system (times in unix seconds). */
export interface ExternalTicketJson {
	id: number
	title: string
	/** Status name; null when the external system did not resolve it. */
	status: string | null
	created_at: number | null
	modified_at: number | null
	/** Names of the tags on the ticket. */
	tags: string[]
	/** Local priority whose label matches one of the tags; null when none does. */
	priority: { id: number; name: string; rank: number; color: string } | null
}

/** Open ticket with the linked conex device and employee it is about; null when unknown. */
export interface OpenTicketJson extends ExternalTicketJson {
	device_id: number | null
	/** Contact person who reported the ticket. */
	employee_id: number | null
}

/**
 * Open tickets of a tenant, cached server-side for up to 30 minutes.
 * `linked` is false (and the list empty) without a company link.
 */
export interface TicketListJson {
	linked: boolean
	/** Base URL of the external system (no trailing slash); null when not linked. */
	base_url: string | null
	/** Page of the linked company in the external system; null when not linked or unsupported. */
	company_url: string | null
	fetched_at: number | null
	tickets: OpenTicketJson[]
}

/** Ticket and file id in the path of a ticket's detail and file download. */
export const TicketParamsSchema = v.object({
	provider: IntegrationProviderSchema,
	ticket: IdSchema,
})

/** File of a ticket; `image` covers the external system's screenshots. */
export const TicketFileParamsSchema = v.object({
	provider: IntegrationProviderSchema,
	ticket: IdSchema,
	kind: v.picklist(['document', 'image']),
	file: IdSchema,
})

export type TicketFileKind = v.InferOutput<typeof TicketFileParamsSchema>['kind']

/** File attached to a ticket that customers may see (internal ones are left out). */
export interface TicketFileJson {
	id: number
	kind: TicketFileKind
	name: string
	mime_type: string | null
	description: string | null
	/** Upload time, unix seconds. */
	created_at: number | null
}

/** Comment on a ticket; internal ones are only sent to `tickets.manage` holders. */
export interface TicketCommentJson {
	id: number
	/** conex user or external employee who wrote it; null when unknown. */
	author: string | null
	title: string | null
	content: string | null
	/** Hidden from customers in the external system. */
	internal: boolean
	/** Unix seconds. */
	created_at: number | null
}

/**
 * One ticket of a tenant, open or closed; 404 when it belongs to another
 * company. Not cached: each request reads the external system.
 */
export interface TicketDetailJson extends OpenTicketJson {
	/** Page of the ticket in the external system; null when unsupported. */
	url: string | null
	content: string | null
	/** Contact person who reported the ticket. */
	remitter: string | null
	/** Device (or employee) the ticket is about, by name. */
	assignment: string | null
	files: TicketFileJson[]
	/** Oldest first. */
	comments: TicketCommentJson[]
}

/** Device that can go on a new ticket. */
export interface TicketDeviceTargetJson {
	id: number
	name: string
	/** Device number (`device_id`). */
	device_id: string | null
	/** Device type model. */
	type: string
	location: string | null
}

/** Employee that can go on a new ticket. */
export interface TicketEmployeeTargetJson {
	id: number
	name: string
	title: string | null
}

/**
 * Devices and employees of a tenant that a new ticket can name: active and
 * linked to the external system, by name.
 */
export interface TicketTargetsJson {
	devices: TicketDeviceTargetJson[]
	employees: TicketEmployeeTargetJson[]
}

export type SyncRunState = 'running' | 'ok' | 'error'

export interface SyncRunJson {
	id: number
	provider: IntegrationProvider
	tenant_id: number | null
	/** Unix seconds. */
	started_at: number
	finished_at: number | null
	state: SyncRunState
	error: string | null
	counts: { tenants: number; devices: number; employees: number; auto_linked: number }
}

/**
 * What a provider supports, so the client gates features on it instead of
 * on the provider id. Static per provider.
 */
export interface IntegrationCapabilities {
	/** Syncs employees (contacts / users); without them the report has no employee level. */
	employees: boolean
	/** Syncs devices; without them the report has no device level. */
	devices: boolean
	/** Opens and lists tickets, with priorities as ticket tags. */
	tickets: boolean
	/** Overwrites external employee fields with conex values and deactivates employees. */
	push: boolean
	/** Device fields whose conex value can overwrite the external one. */
	device_push: readonly ExternalPushField[]
	/**
	 * Device fields whose external value can be taken into conex; a value
	 * missing in conex is then reported as a mismatch too.
	 */
	device_pull: readonly ExternalPullField[]
	/** Creates conex devices in the external system. */
	create_device: boolean
	/** Sets external devices inactive. */
	deactivate_device: boolean
	/** Creates conex employees in the external system. */
	create_employee: boolean
	/** External tenants carry a customer number that is compared with the conex one. */
	customer_numbers: boolean
	/**
	 * conex object an external tenant links to, one each way: a tenant (TANSS
	 * company), or a site (UniFi console; a tenant then has one per site, and
	 * devices are compared per site instead of per tenant).
	 */
	link_level: 'tenant' | 'site'
}

/** Integration without secrets: only whether they are set. */
export interface IntegrationJson {
	id: number
	provider: IntegrationProvider
	/** Null for providers without a configurable server. */
	base_url: string | null
	/** Null for providers that do not log in with a user. */
	username: string | null
	/** Provider-specific plain settings. */
	settings: Record<string, unknown>
	/** Per secret field of the provider: whether a value is stored. */
	secrets_set: Record<string, boolean>
	capabilities: IntegrationCapabilities
	/**
	 * Device roles the integration matches devices of (descendant roles
	 * included); empty matches no device.
	 */
	device_role_ids: number[]
	enabled: boolean
	created_at: number
	updated_at: number
	last_login_ok_at: number | null
	last_error: string | null
	last_sync: SyncRunJson | null
}

/** Normalized external tenant (TANSS company, UniFi console, Entra tenant). */
export interface ExternalTenantJson {
	external_id: string
	/** Customer number (TANSS); null for providers without one. */
	display_id: string | null
	name: string
	active: boolean
	/** Private person, not a business customer (never offered for linking). */
	private: boolean
	/** Headquarter company of a branch. */
	headquarter_id: string | null
	/**
	 * Verified mail domains (M365), compared with the tenant's primary mail
	 * address; absent for providers without them.
	 */
	domains?: string[]
	/**
	 * Slug of the console's UniFi Network site in its web UI (`default`
	 * unless renamed); absent when the console has none or several.
	 */
	network_site?: string
}

/** External tenant plus the conex tenant or site (`link_level`) it is linked to (picker rows). */
export interface ExternalTenantListItem extends ExternalTenantJson {
	linked_entity_id: number | null
	ignored: boolean
}

/** Normalized external device (e.g. TANSS PC/server). */
export interface ExternalDeviceJson {
	/** Type-prefixed, e.g. `pc:123`. */
	external_id: string
	external_tenant_id: string
	kind: string
	name: string
	serial: string | null
	manufacturer: string | null
	model: string | null
	macs: string[]
	ips: string[]
	/** UniFi administrative state by one-based port number, when reported. */
	port_enabled?: Record<string, boolean>
	/**
	 * UniFi: when a port last had a link (unix seconds; the sync time while
	 * it is up), by one-based port number; ports never seen up are left out.
	 */
	port_last_seen?: Record<string, number>
	/** UniFi: ports with a link at sync time (one-based numbers). */
	ports_up?: number[]
	/** UniFi: ports the switch uplinks through (one-based numbers). */
	uplink_ports?: number[]
	/** UniFi: device seen on a port (LLDP or uplink), by one-based port number. */
	port_neighbors?: Record<string, PortNeighbor>
	/**
	 * UniFi: wired clients seen on a port, by one-based port number, for ports
	 * with several and no other neighbor (likely an unmanaged switch).
	 */
	port_client_counts?: Record<string, number>
	active: boolean
}

/** A device a switch port is connected to, as reported by UniFi. */
export interface PortNeighbor {
	/** MAC address (chassis id) of the neighbor, upper-case hex without separators. */
	mac: string
	/** One-based port number on the neighbor; null when unknown. */
	port: number | null
	/** Name the neighbor announces (LLDP system name); null when unknown. */
	name: string | null
}

/** Normalized external employee (TANSS contact person of a company). */
export interface ExternalEmployeeJson {
	external_id: string
	/** Preferred company, else the first assigned one; null when unassigned. */
	external_tenant_id: string | null
	/** Every company the employee is assigned to. */
	external_tenant_ids: string[]
	/** First + last name. */
	name: string
	first_name: string | null
	last_name: string
	salutation: EmployeeSalutation | null
	title: string | null
	email: string | null
	phone: string | null
	mobile: string | null
	active: boolean
}

export type ExternalLinkState = 'linked' | 'ignored'

export interface ExternalLinkJson {
	id: number
	provider: IntegrationProvider
	entity_type: LinkEntityType
	entity_id: number | null
	external_id: string
	external_tenant_id: string | null
	state: ExternalLinkState
	method: 'manual' | 'auto'
	created_by: number | null
	created_at: number
}

export const DEVICE_COMPARE_FIELDS = ['name', 'serial', 'manufacturer', 'model'] as const

export type DeviceCompareField = (typeof DEVICE_COMPARE_FIELDS)[number]

/**
 * Local field used in a comparison; UniFi's model is compared to the part
 * number. `macs` and `ips` (comma-separated lists) are display-only and never
 * pushed or pulled; `mac` only names the key a device was matched by.
 */
export type DeviceComparisonField =
	DeviceCompareField | 'part_number' | 'macs' | 'ips' | 'mac' | 'port_enabled' | 'port_peer'

export const EMPLOYEE_COMPARE_FIELDS = [
	'first_name',
	'last_name',
	'salutation',
	'title',
	'email',
	'phone',
	'mobile',
] as const

export type EmployeeCompareField = (typeof EMPLOYEE_COMPARE_FIELDS)[number]

export const FINDING_KINDS = [
	'tenant_unlinked',
	'site_unlinked',
	'tenant_missing_in_conex',
	'tenant_stale',
	'tenant_inactive',
	'tenant_customer_number_mismatch',
	'tenant_domain_unverified',
	'device_missing_in_conex',
	'device_missing_in_external',
	'device_suggestion',
	'device_stale',
	'device_mismatch',
	'device_assignment_mismatch',
	'device_status_mismatch',
	'device_port_mismatch',
	'device_connection_mismatch',
	'employee_missing_in_conex',
	'employee_missing_in_external',
	'employee_suggestion',
	'employee_stale',
	'employee_mismatch',
	'employee_assignment_mismatch',
	'employee_status_mismatch',
	'employee_inactive_in_external',
	'priority_tag_missing',
] as const

export type FindingKind = (typeof FINDING_KINDS)[number]

/** Connection state of the port of a `port_enabled` finding or comparison. */
export interface PortLinkState {
	/** conex port (interface) the one-based port number maps to. */
	interface_id: number
	/** The conex port is cabled. */
	cabled: boolean
	/** When UniFi last saw a link on the port (unix seconds); null when never. */
	last_seen: number | null
	/** UniFi reported a link at sync time; it cannot be disabled there. */
	up: boolean
	/** The switch uplinks through this port; it cannot be disabled in UniFi. */
	uplink: boolean
}

/**
 * The two ends of a `port_peer` finding: a switch port and the conex port
 * of the device UniFi sees connected to it.
 */
export interface PortPeerState {
	/** conex port (interface) the switch's one-based port number maps to. */
	interface_id: number
	/** The switch port is cabled in conex. */
	cabled: boolean
	/** conex device UniFi sees on the port; null when its MAC is unknown in conex. */
	peer_device_id: number | null
	/** Its conex port; null when UniFi does not say which one. */
	peer_interface_id: number | null
	/**
	 * A cable of either port already leads to a device, so they cannot be
	 * connected. Cabling that ends open in a patch panel or PoE injector does not count.
	 */
	blocked: boolean
	/** Wired clients UniFi sees on the port when several (likely an unmanaged switch). */
	clients?: number
	/** Device unknown in conex, to import it. */
	neighbor?: UnknownNeighbor
}

/** A device UniFi sees on a port that conex does not know. */
export interface UnknownNeighbor {
	/** Upper-case hex without separators. */
	mac: string
	name: string | null
	/** Device type matching its UniFi model; null when undetermined. */
	device_type_id: number | null
}

/** One consistency finding. Unused fields are null. */
export interface IntegrationFinding {
	port_number?: number
	port?: PortLinkState
	peer?: PortPeerState
	kind: FindingKind
	tenant_id: number | null
	tenant_name: string | null
	/** Site of site-level findings (`link_level: 'site'`) and their devices. */
	site_id: number | null
	site_name: string | null
	device_id: number | null
	device_name: string | null
	employee_id: number | null
	employee_name: string | null
	link_id: number | null
	external_id: string | null
	external_name: string | null
	external_tenant_id: string | null
	/**
	 * `tenant` only on `*_assignment_mismatch` (`site` instead for site-level
	 * providers); `status` on `*_status_mismatch` and
	 * `employee_inactive_in_external`; `priority` on `priority_tag_missing`
	 * (priority label in `local`).
	 */
	field:
		| DeviceComparisonField
		| EmployeeCompareField
		| 'customer_number'
		| 'domain'
		| 'tenant'
		| 'site'
		| 'status'
		| 'priority'
		| null
	local: string | null
	/** On an employee suggestion, the external employee's active/inactive status. */
	remote: string | null
}

export interface IntegrationReport {
	provider: IntegrationProvider
	/** Finish time of the last successful sync (unix seconds), null = never. */
	synced_at: number | null
	findings: IntegrationFinding[]
}

/** Side-by-side value of one compared device or employee field. */
export interface FieldComparison {
	port_number?: number
	port?: PortLinkState
	peer?: PortPeerState
	field: DeviceComparisonField | EmployeeCompareField
	local: string | null
	remote: string | null
	equal: boolean
}

/** conex side of the link board. */
export interface LinkBoardLocal {
	/** Device board only: identifies a VM rather than a physical device. */
	vm?: boolean
	id: number
	name: string
	/** Tenant group, site tenant, device manufacturer + model, or employee title + email. */
	detail: string | null
	serial: string | null
	active: boolean
	link_id: number | null
	external_id: string | null
	/** Name of the linked external object; null when it no longer exists. */
	external_name: string | null
	/** True when the conex object is ignored as missing in the external system. */
	ignored: boolean
	/** Unambiguous match candidate among the free external objects. */
	suggestion: {
		external_id: string
		via: 'name' | 'serial' | 'device_id' | 'mac' | 'email'
	} | null
}

/** External side of the link board. */
export interface LinkBoardExternal {
	/** Device board only: identifies a VM rather than a physical device. */
	vm?: boolean
	external_id: string
	name: string
	/** Customer number, device manufacturer + model, or employee title + email. */
	detail: string | null
	serial: string | null
	active: boolean
	link_id: number | null
	state: ExternalLinkState | null
	entity_id: number | null
	/** Name of the linked conex object (may lie outside the board). */
	entity_name: string | null
	/** Device boards: the conex device type matching its model (and manufacturer), if unique. */
	device_type_id?: number | null
}

/** Both sides of one link level, for side-by-side linking. */
export interface LinkBoard {
	provider: IntegrationProvider
	entity_type: v.InferOutput<typeof LinkBoardQuerySchema>['entity_type']
	/** Finish time of the last successful sync (unix seconds), null = never. */
	synced_at: number | null
	/** Device/employee board: external tenants linked to the tenant (empty = not linked). */
	external_tenants: ExternalTenantJson[]
	local: LinkBoardLocal[]
	external: LinkBoardExternal[]
}

/** Integration card on the tenant detail page. */
export interface TenantIntegrationStatus {
	/**
	 * Linked external tenants: at most one, or one per site of the tenant for
	 * providers with `link_level: 'site'` (`site` set); `external` is null
	 * when it no longer exists.
	 */
	links: {
		link: ExternalLinkJson
		external: ExternalTenantJson | null
		/** Page of the external tenant in the provider's web UI; null when unsupported. */
		url: string | null
		site: { id: number; name: string } | null
	}[]
	finding_counts: Partial<Record<FindingKind, number>>
}

/** Integration card on the device detail page. */
export interface DeviceIntegrationStatus {
	link: ExternalLinkJson | null
	external: ExternalDeviceJson | null
	/** Page of the linked device in the provider's web UI; null without link or deep link. */
	url: string | null
	/** Remote desktop page of the linked device in the provider's web UI; null without support. */
	remote_url: string | null
	fields: FieldComparison[]
	/** External tenants linked to the device's tenant (to its site for `link_level: 'site'`). */
	external_tenants: ExternalTenantJson[]
	/** Unlinked, not ignored external devices of those tenants (link picker). */
	candidates: ExternalDeviceJson[]
}

/** Pages of a linked virtual machine (an external device) in the provider's web UI. */
export interface VmIntegrationStatus {
	link: ExternalLinkJson | null
	/** Page of the linked VM in the provider's web UI; null without link or deep link. */
	url: string | null
	/** Remote desktop page of the linked VM; null without support. */
	remote_url: string | null
}

/** Integration card on the employee detail page. */
export interface EmployeeIntegrationStatus {
	link: ExternalLinkJson | null
	external: ExternalEmployeeJson | null
	/** Page of the linked employee in the provider's web UI; null without link or deep link. */
	url: string | null
	fields: FieldComparison[]
	/** External tenants linked to the employee's tenant. */
	external_tenants: ExternalTenantJson[]
	/** Unlinked, not ignored external employees of those tenants (link picker). */
	candidates: ExternalEmployeeJson[]
}

// ---------------------------------------------------------------------------
// Microsoft 365: customer Entra tenants that consented to the MSP's
// multi-tenant app. The app cannot ask Graph which tenants consented, so
// conex keeps the list (`m365_tenants`); it feeds the sync.
// ---------------------------------------------------------------------------

/** Consented customer tenant and the outcome of its last fetch. */
export interface M365TenantJson {
	ms_tenant_id: string
	display_name: string | null
	default_domain: string | null
	consented_at: number
	last_ok_at: number | null
	last_error: string | null
	/** conex tenant linked to it, null when none. */
	linked_tenant_id: number | null
}

/** Admin consent link for one conex tenant; `?tenant=` and the client's origin. */
export const M365ConsentLinkQuerySchema = v.object({
	tenant: IdSchema,
	/** `window.location.origin`; ignored when `frontendUrl` is configured. */
	origin: v.optional(v.pipe(v.string(), v.url(), v.maxLength(500)), undefined),
})

export interface M365ConsentLinkJson {
	url: string
	/** The redirect URI to register in the app (`…/api/integrations/m365/consent`). */
	redirect_uri: string
	/** Unix seconds; the link's signed state expires then. */
	expires_at: number
}

/**
 * Connects a conex tenant to an Entra tenant whose admin already consented
 * (another way than the consent link): proven by reading `/organization`.
 */
export const M365ConnectSchema = v.strictObject({
	tenant_id: IdSchema,
	ms_tenant: EntraTenantSchema,
})

export const M365TenantParamsSchema = v.object({ ms_tenant_id: EntraTenantGuidSchema })

/** Query Entra appends to the consent redirect (all optional, nothing trusted). */
export const M365ConsentCallbackQuerySchema = v.object({
	tenant: v.optional(v.pipe(v.string(), v.maxLength(253)), undefined),
	state: v.optional(v.pipe(v.string(), v.maxLength(500)), undefined),
	admin_consent: v.optional(v.pipe(v.string(), v.maxLength(10)), undefined),
	error: v.optional(v.pipe(v.string(), v.maxLength(200)), undefined),
	error_description: v.optional(v.pipe(v.string(), v.maxLength(2000)), undefined),
})

// ---------------------------------------------------------------------------
// Saved filters: named FilterTable filter sets, stored per table for all
// users. `values` maps filter keys (plus the quick search `q`) to a text or
// a list of selected options, as the table hands them out. `layout` names a
// saved layout of the same table applied with the filter; a name no saved
// layout has is ignored (filters saved before it existed have none).
// ---------------------------------------------------------------------------

const SavedFilterTableKeySchema = v.pipe(v.string(), v.regex(/^[a-z0-9_.-]{1,100}$/))

export const SavedFilterTableParamsSchema = v.object({
	table: SavedFilterTableKeySchema,
})

/** One saved filter by its table and 0-based position in that table's list. */
export const SavedFilterEntryParamsSchema = v.object({
	table: SavedFilterTableKeySchema,
	position: v.pipe(
		v.string(),
		v.regex(/^\d{1,3}$/),
		v.transform((raw) => Number(raw)),
	),
})

/** `?search=` matches the filter name; `?table=a,b` limits the tables. */
export const SavedFilterListQuerySchema = v.object({
	...ListQueryEntries,
	table: v.optional(
		v.pipe(CsvListSchema, v.array(SavedFilterTableKeySchema), v.transform(emptyAsUndefined)),
		undefined,
	),
})

export type SavedFilterListQuery = v.InferOutput<typeof SavedFilterListQuerySchema>

const SavedFilterValueSchema = v.union([
	v.pipe(v.string(), v.maxLength(500)),
	v.pipe(v.array(v.pipe(v.string(), v.maxLength(500))), v.maxLength(100)),
])

export const SavedFilterSchema = v.strictObject({
	name: NameSchema,
	values: v.record(v.pipe(v.string(), v.maxLength(100)), SavedFilterValueSchema),
	layout: v.optional(NameSchema),
})

/** Full list of a table's saved filters; a PUT replaces the stored list. */
export const SavedFilterListSchema = v.pipe(v.array(SavedFilterSchema), v.maxLength(100))

export type SavedFilterJson = v.InferOutput<typeof SavedFilterSchema>

/**
 * Replaces one saved filter. `current_name` is the name the client saw at
 * `position`: when the list changed meanwhile, the server answers 409 instead
 * of overwriting another filter.
 */
export const SavedFilterUpdateSchema = v.strictObject({
	current_name: NameSchema,
	filter: SavedFilterSchema,
})

export type SavedFilterUpdate = v.InferOutput<typeof SavedFilterUpdateSchema>

/** Delete guard, see {@link SavedFilterUpdateSchema}. */
export const SavedFilterDeleteQuerySchema = v.object({
	name: NameSchema,
})

/** The fields every saved-list overview entry shares (saved filters, layouts). */
export interface SavedListEntryBase {
	table: string
	/** 0-based position in the table's list (its tab or menu order). */
	position: number
	name: string
	/** Unix seconds of the table's last save. */
	updated_at: number
}

/** Overview page plus every table key that holds saved items (for the table filter). */
export interface SavedListPageJson<E extends SavedListEntryBase> {
	items: E[]
	total: number
	page: number
	limit: number
	tables: string[]
}

/** One saved filter of the overview across all tables. */
export interface SavedFilterEntryJson extends SavedListEntryBase {
	values: SavedFilterJson['values']
	layout?: string
}

export type SavedFilterPageJson = SavedListPageJson<SavedFilterEntryJson>

// ---------------------------------------------------------------------------
// Saved layouts: named DataTable column layouts (visible columns, order,
// pixel widths), stored per table for all users like the saved filters.
// The table key, entry and list query params are shared with them.
// ---------------------------------------------------------------------------

const ColumnKeySchema = v.pipe(v.string(), v.maxLength(100))

export const SavedLayoutSchema = v.strictObject({
	name: NameSchema,
	layout: v.strictObject({
		visibleColumns: v.pipe(v.array(ColumnKeySchema), v.maxLength(200)),
		columnOrder: v.pipe(v.array(ColumnKeySchema), v.maxLength(200)),
		columnWidths: v.optional(
			v.record(
				ColumnKeySchema,
				v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(10000)),
			),
		),
	}),
})

/** Full list of a table's saved layouts; a PUT replaces the stored list. */
export const SavedLayoutListSchema = v.pipe(v.array(SavedLayoutSchema), v.maxLength(100))

export type SavedLayoutJson = v.InferOutput<typeof SavedLayoutSchema>

/** Replaces one saved layout, guarded like {@link SavedFilterUpdateSchema}. */
export const SavedLayoutUpdateSchema = v.strictObject({
	current_name: NameSchema,
	layout: SavedLayoutSchema,
})

export type SavedLayoutUpdate = v.InferOutput<typeof SavedLayoutUpdateSchema>

/** One saved layout of the overview across all tables. */
export interface SavedLayoutEntryJson extends SavedListEntryBase {
	layout: SavedLayoutJson['layout']
}

export type SavedLayoutPageJson = SavedListPageJson<SavedLayoutEntryJson>

// ---------------------------------------------------------------------------
// Calendar sync: TANSS appointments (Einsatzplanung) → Outlook calendars of
// the mapped technicians through Microsoft Graph. One direction only; all
// routes need `integrations.manage`. See `docs/src/integrations/calendar-sync.md`.
// ---------------------------------------------------------------------------

/** Entra tenant: directory id (GUID) or a verified domain. */
const MsTenantIdSchema = v.pipe(
	v.string(),
	v.trim(),
	v.minLength(1, 'Tenant ID is required'),
	v.maxLength(200),
	v.regex(/^[A-Za-z0-9.-]+$/, 'Must be a tenant id or domain'),
)

const MsClientIdSchema = v.pipe(
	v.string(),
	v.trim(),
	v.regex(
		/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/,
		'Must be an application (client) id',
	),
)

/** Mailbox user principal name (or primary SMTP address). */
const MailboxUpnSchema = v.pipe(
	v.string(),
	v.trim(),
	v.toLowerCase(),
	v.maxLength(200),
	v.email('Must be an email address / UPN'),
)

export const CALENDAR_SYNC_MIN_INTERVAL = 1
export const CALENDAR_SYNC_MAX_INTERVAL = 1440

/**
 * Calendar sync settings. The client secret is write-only: omitted keeps
 * the stored one. Changed credentials are verified (token request) first.
 */
export const CalendarSyncConfigSchema = v.strictObject({
	ms_tenant_id: MsTenantIdSchema,
	client_id: MsClientIdSchema,
	client_secret: v.optional(SecretSchema, undefined),
	enabled: v.boolean(),
	interval_minutes: v.pipe(
		v.number(),
		v.integer(),
		v.minValue(CALENDAR_SYNC_MIN_INTERVAL),
		v.maxValue(CALENDAR_SYNC_MAX_INTERVAL),
	),
})

/**
 * "Test connection": the unsaved form values; a missing secret falls back
 * to the stored one. With `mailbox_upn` the app must also reach that
 * mailbox's calendar.
 */
export const CalendarSyncTestSchema = v.strictObject({
	ms_tenant_id: MsTenantIdSchema,
	client_id: MsClientIdSchema,
	client_secret: v.optional(SecretSchema, undefined),
	mailbox_upn: v.optional(MailboxUpnSchema, undefined),
})

/** Technician → mailbox mapping (`PUT /calendar-sync/mappings/:tanssEmployeeId`). */
export const CalendarMappingSchema = v.strictObject({
	mailbox_upn: MailboxUpnSchema,
	enabled: v.boolean(),
})

export const CalendarMappingParamsSchema = v.object({ tanssEmployeeId: IdSchema })

export type CalendarSyncConfig = v.InferOutput<typeof CalendarSyncConfigSchema>
export type CalendarSyncTest = v.InferOutput<typeof CalendarSyncTestSchema>
export type CalendarMapping = v.InferOutput<typeof CalendarMappingSchema>

export interface CalendarSyncRunCounts {
	created: number
	updated: number
	deleted: number
	failed: number
}

export interface CalendarSyncRunJson {
	id: number
	/** Unix seconds. */
	started_at: number
	finished_at: number | null
	state: SyncRunState
	error: string | null
	counts: CalendarSyncRunCounts
}

/** Settings without the secret: only whether it is set. */
export interface CalendarSyncConfigJson {
	/** False until the settings were saved once. */
	configured: boolean
	ms_tenant_id: string
	client_id: string
	has_secret: boolean
	enabled: boolean
	interval_minutes: number
	last_error: string | null
	updated_at: number | null
	last_run: CalendarSyncRunJson | null
}

export interface CalendarMappingJson {
	tanss_employee_id: number
	mailbox_upn: string
	enabled: boolean
	created_at: number
}

/** TANSS technician with its mapping and the suggested mailbox (TANSS email). */
export interface CalendarTechnicianJson {
	tanss_employee_id: number
	name: string
	email: string | null
	mapping: CalendarMappingJson | null
}

// ---------------------------------------------------------------------------
// AI (`routes/ai.ts`)
// ---------------------------------------------------------------------------

/**
 * An OpenCode Zen model id (`big-pickle`, `deepseek-v4.1-flash-free`); conex
 * only offers the free ones.
 */
const AiModelIdSchema = v.pipe(
	v.string(),
	v.trim(),
	v.minLength(1),
	v.maxLength(200),
	v.regex(/^[\w.:-]+$/, 'Not a model id'),
)

/**
 * A model variant (opencode's name for a reasoning effort, e.g. `low`,
 * `high`, `max`); which ones exist depends on the model.
 */
const AiVariantSchema = v.pipe(
	v.string(),
	v.trim(),
	v.minLength(1),
	v.maxLength(50),
	v.regex(/^[\w.-]+$/, 'Not a variant'),
)

/** `GET /ai/status`: whether the AI can be offered, and what users may pick. */
export interface AiStatusJson {
	/**
	 * An `[ai]` section is configured, integrations are not offline and the
	 * global settings name a default model.
	 */
	enabled: boolean
	/** Default model (global settings); null while none is chosen. */
	model: string | null
	/** Default variant; null = the model's own default. */
	variant: string | null
	/** Model and variant pairs a user may pick instead of the default (global settings). */
	choices: AiChoiceJson[]
}

/** A model with a variant, offered to users as one option. */
export interface AiChoiceJson {
	/** OpenCode Zen model id. */
	id: string
	/** Display name of the model. */
	name: string
	/** Null = the model's own default. */
	variant: string | null
}

/**
 * Body of the AI generate endpoints: one of the `AiStatusJson` choices
 * (`variant` omitted = null); no model = the default.
 */
export const AiGenerateSchema = v.strictObject({
	model: v.optional(AiModelIdSchema),
	variant: v.optional(v.nullable(AiVariantSchema)),
})

export type AiGenerate = v.InferOutput<typeof AiGenerateSchema>

/** A web page a researched AI reply rests on. */
export interface AiSourceJson {
	url: string
	title: string | null
}

// ---------------------------------------------------------------------------
// Global settings (`routes/global_settings.ts`)
// ---------------------------------------------------------------------------

/** Cutoff that ends every billing period on the last Friday of the month. */
export const BILLING_CUTOFF_LAST_FRIDAY = 'last_friday'

/**
 * When a billing period ends: a day of month (1–28) or the last Friday of the
 * month. Null (in the settings) = the last day of the month.
 */
export const BillingCutoffSchema = v.union([
	v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(28)),
	v.literal(BILLING_CUTOFF_LAST_FRIDAY),
])

export type BillingCutoff = v.InferOutput<typeof BillingCutoffSchema>

/**
 * `PATCH /global-settings`: only the given fields change. `null` clears a
 * setting, so its default applies again.
 */
/** Most model and variant pairs admins can offer users. */
export const AI_CHOICES_MAX = 20

const AiChoiceSchema = v.strictObject({
	id: AiModelIdSchema,
	name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200)),
	variant: v.nullable(AiVariantSchema),
})

/** Rejects a list that holds an entry twice, compared by `key`. */
function unique<T>(key: (item: T) => unknown): v.CheckAction<T[], 'Duplicate entries'> {
	return v.check((list: T[]) => new Set(list.map(key)).size === list.length, 'Duplicate entries')
}

export const GlobalSettingsUpdateSchema = v.strictObject({
	ai_model: v.optional(v.nullable(AiModelIdSchema), undefined),
	ai_variant: v.optional(v.nullable(AiVariantSchema), undefined),
	ai_choices: v.optional(
		v.pipe(
			v.array(AiChoiceSchema),
			v.maxLength(AI_CHOICES_MAX),
			unique((c: AiChoiceJson) => `${c.id}|${c.variant ?? ''}`),
		),
	),
	billing_cutoff: v.optional(v.nullable(BillingCutoffSchema), undefined),
	/** Counter the next free device ID is searched from; null = the default. */
	next_device_id: v.optional(v.nullable(DeviceIdValueSchema), undefined),
})

export type GlobalSettingsUpdate = v.InferOutput<typeof GlobalSettingsUpdateSchema>

/** `GET /global-settings`. */
export interface GlobalSettingsJson {
	/** Default model; null = none chosen, the AI is not offered. */
	ai_model: string | null
	/** Default variant; null = the model's default. */
	ai_variant: string | null
	/** Model and variant pairs users may pick instead of the default; empty = no choice. */
	ai_choices: AiChoiceJson[]
	/** When the billing period ends; null = the last day of the month. */
	billing_cutoff: BillingCutoff | null
	/** The server config has an `[ai]` section. */
	ai_configured: boolean
	/** MSP logo (`GET /attachments/:id/file`); null = none uploaded. */
	logo_attachment_id: number | null
	/** Lowest free device ID from the counter on; null when none is left. */
	next_device_id: string | null
	updated_at: number | null
}

/** A free OpenCode Zen model (`GET /global-settings/ai-models`). */
export interface AiModelJson {
	/** OpenCode Zen model id. */
	id: string
	/** Display name reported by opencode. */
	name: string
	/** Variants (reasoning efforts) the model offers; empty = none to pick. */
	variants: string[]
}

// ---------------------------------------------------------------------------
// Billing: monthly lot counts of the managed bundles (`billing.manage`).
// A period (`YYYY-MM`) ends at the cutoff day (global setting) at midnight,
// Europe/Berlin; a snapshot then freezes the counts and the objects behind
// them. Drafts may be retaken and edited, final periods never change.
// ---------------------------------------------------------------------------

/** Billing period: a calendar month, `YYYY-MM`. */
export const BillingPeriodSchema = v.pipe(
	v.string(),
	v.regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Period must be YYYY-MM'),
)

export const BillingPeriodParamsSchema = v.object({ period: BillingPeriodSchema })

export const BILLING_PERIOD_STATES = ['draft', 'final'] as const

export type BillingPeriodState = (typeof BILLING_PERIOD_STATES)[number]

/** Kinds of objects behind a count. */
export const BILLING_ITEM_TYPES = ['device', 'vm', 'employee', 'interface', 'm365_user'] as const

export type BillingItemType = (typeof BILLING_ITEM_TYPES)[number]

/**
 * Findings that are not billed:
 * - `not_contracted`: an object falls under a bundle its tenant has no contract
 *   for (not raised for tenants ignored in billing)
 * - `backup_not_contracted`: legacy (stored periods): backed up, but no
 *   contracted bundle billed backups
 * - `no_tenant`: an object falling under a bundle has no tenant
 * - `hostless_vm`: VMs without host are not billed yet
 * - `m365_not_linked`, `m365_stale`, `m365_unlicensed`: legacy (stored
 *   periods): findings of the former `m365_users` metric
 * - `sum_value_missing`: an object billed in a sum has the module, but the
 *   summed field is empty
 * - `storage_missing`: legacy (stored periods): no stored data typed in for
 *   a contract
 */
export const BILLING_EXCEPTION_KINDS = [
	'not_contracted',
	'backup_not_contracted',
	'no_tenant',
	'hostless_vm',
	'm365_not_linked',
	'm365_stale',
	'm365_unlicensed',
	'sum_value_missing',
	'storage_missing',
] as const

export type BillingExceptionKind = (typeof BILLING_EXCEPTION_KINDS)[number]

export interface BillingExceptionJson {
	kind: BillingExceptionKind
	tenant_id: number | null
	tenant_name: string | null
	bundle_id: number | null
	bundle_name: string | null
	item_type: BillingItemType | null
	/** Device / VM id the item links to; null for other items. */
	ref_id: number | null
	item_repr: string | null
}

/** One billed line: a metric of a contracted bundle for one tenant. */
export interface BillingCountJson {
	tenant_id: number
	tenant_name: string
	customer_number: string | null
	bundle_id: number
	bundle_name: string
	service_level_name: string
	metric: BillingLineMetric
	/** Custom name of a `presence` line; empty for the metric's own. */
	line_name: string
	/** Counted objects, the rounded-up sum for `sum`, or GB for legacy `storage`. */
	quantity: number
	lots: number
	/** Lots of the previous snapshot (0 when it lacks the line); null without one. */
	previous_lots: number | null
	/** Legacy (stored periods): a typed-in `storage` value carried over from an earlier period. */
	carried: boolean
}

export interface BillingPeriodJson {
	period: string
	state: BillingPeriodState
	cutoff_at: number
	taken_at: number
	/** Null when the snapshot was taken automatically. */
	taken_by: string | null
	finalized_at: number | null
	finalized_by: string | null
}

/** A bundle as a column group of the report: its metrics in display order. */
export interface BillingBundleJson {
	id: number
	name: string
	metrics: BillingLineMetricConfig[]
}

/** `GET /billing/periods/:period`. */
export interface BillingReportJson {
	period: string
	cutoff_at: number
	/** Null while the period is not stored (live counts). */
	snapshot: BillingPeriodJson | null
	/** Stored period the changes compare against. */
	previous_period: string | null
	bundles: BillingBundleJson[]
	counts: BillingCountJson[]
	exceptions: BillingExceptionJson[]
	added: number
	removed: number
}

/** `GET /billing`: stored periods and where the calendar stands. */
export interface BillingOverviewJson {
	/** Newest first. */
	periods: BillingPeriodJson[]
	/** Period running now (live counts). */
	current_period: string
	/** Latest period whose cutoff has passed: the one to snapshot. */
	due_period: string
	/** When a period ends; null = the last day of the month. */
	cutoff: BillingCutoff | null
}

export const BillingItemsQuerySchema = v.object({
	tenant: IdSchema,
	bundle: IdSchema,
	metric: BillingLineMetricSchema,
	/** `line_name` of the line; empty for the metric's own. */
	name: v.optional(v.pipe(v.string(), v.maxLength(PRESENCE_NAME_MAX)), ''),
})

export type BillingItemsQuery = v.InferOutput<typeof BillingItemsQuerySchema>

/** An object behind a count, with its change against the previous snapshot. */
export interface BillingItemJson {
	tenant_id: number
	tenant_name: string
	bundle_id: number
	bundle_name: string
	metric: BillingLineMetric
	line_name: string
	item_type: BillingItemType
	item_id: string
	ref_id: number | null
	item_repr: string
	detail: string | null
	change: 'added' | 'removed' | null
}

/** Average and worst time of one route pattern (`GET /devices/:id`). */
export interface RouteTimingJson {
	route: string
	count: number
	avg_ms: number
	max_ms: number
}

/** Database figures of `GET /health/details`; null fields when the database did not answer. */
export interface DatabaseHealthJson {
	ok: boolean
	/** Round trip of `select 1`. */
	latency_ms: number | null
	version: string | null
	size_bytes: number | null
	/** Connections to this database, from any client. */
	connections: number | null
	error: string | null
}

/** `GET /health/details`: basic profiling of the running server; global `settings.manage` only. */
export interface HealthDetailsJson {
	status: 'ok'
	version: string
	started_at: number
	uptime_s: number
	runtime: { bun: string; platform: string; arch: string; pid: number; cpus: number }
	/** Bytes. */
	memory: { rss: number; heap_used: number; heap_total: number; external: number }
	/** CPU seconds since start; `avg_percent` of one core over the uptime. */
	cpu: { user_s: number; system_s: number; avg_percent: number; load_avg: number[] }
	event_loop_lag_ms: number
	requests: {
		total: number
		by_status: Record<'2xx' | '3xx' | '4xx' | '5xx', number>
		/** Requests the percentiles cover (the latest ones). */
		sample_size: number
		p50_ms: number
		p95_ms: number
		p99_ms: number
		slowest_routes: RouteTimingJson[]
	}
	database: DatabaseHealthJson
}
