import { Result } from 'better-result'
import { and, eq, inArray, ne, sql } from 'drizzle-orm'
import type { ModuleData } from 'shared/src/modules'
import {
	type BackupReport,
	BackupReportSchema,
	backupState,
	type TerraLastImport,
	type TerraPreview,
	type TerraTarget,
} from 'shared/src/schemas'
import * as v from 'valibot'
import { getDb } from '../db/connection'
import { ValidationError } from '../db/errors'
import { errOf } from '../db/list'
import { modulesOf } from '../db/object_modules'
import { devices, object_modules, tenants, virtual_machines } from '../schema'
import { parseCsv } from '../util/csv'

const columns = [
	'Computer',
	'Job Name',
	'Job Type',
	'Last Backup Date',
	'Last Backup Status',
	'Skipped',
	'Last Completed Backup',
	'Backup Size',
	'Agent Status',
	'Site Name',
	'Parent Name',
] as const
const units: Record<string, number> = { B: 1, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12, PB: 1e15 }

// Sum bytes before converting to the billable decimal GB field.
function bytes(value: string): number | null {
	const match = /^(\d+(?:[.,]\d+)?)\s*([KMGTP]?B)$/i.exec(value)
	if (!match) {
		return null
	}
	const amount = Math.round(
		Number(match[1]?.replace(',', '.')) * (units[match[2]?.toUpperCase() ?? ''] ?? NaN),
	)
	return Number.isSafeInteger(amount) ? amount : null
}

export function parseTerra(text: string, modified: number): Result<TerraPreview[], Error> {
	const parsed = parseCsv(text.replace(/^\uFEFF/, ''))
	if (Result.isError(parsed)) {
		return Result.err(new ValidationError(parsed.error.message))
	}
	const { header, rows } = parsed.value
	const missing = columns.filter((col) => !header.includes(col))
	if (missing.length) {
		return Result.err(new ValidationError(`Missing CSV columns: ${missing.join(', ')}`))
	}
	if (!rows.length) {
		return Result.err(new ValidationError('No backup jobs in CSV'))
	}
	const groups = new Map<string, { report: BackupReport; totalBytes: number | null }>()
	const uploaded_at = Math.floor(Date.now() / 1000)
	const file_modified = Math.floor(modified / 1000)
	const indices = columns.map((col) => header.indexOf(col))
	const seen = new Set<string>()
	for (const [index, row] of rows.entries()) {
		const [
			computer = '',
			name = '',
			type = '',
			date = '',
			status = '',
			skipped = '',
			completed = '',
			size = '',
			agent = '',
			site = '',
			parent = '',
		] = indices.map((i) => row[i])
		const key = JSON.stringify([parent, site, computer].map((s) => s.toLowerCase()))
		const jobKey = JSON.stringify([key, name.toLowerCase(), type.toLowerCase()])
		if (!computer || !name || seen.has(jobKey)) {
			return Result.err(
				new ValidationError(
					`CSV row ${index + 2}: missing computer or job name, or duplicate job`,
				),
			)
		}
		seen.add(jobKey)
		const group = groups.get(key) ?? {
			report: {
				computer,
				site,
				parent,
				uploaded_at,
				file_modified,
				jobs: [] as BackupReport['jobs'],
			},
			totalBytes: 0,
		}
		group.report.jobs.push({ name, type, date, status, skipped, completed, size, agent })
		const amount = bytes(size)
		if (size && amount === null) {
			return Result.err(
				new ValidationError(`CSV row ${index + 2}: invalid backup size "${size}"`),
			)
		}
		// An incomplete report must never overwrite the existing size with a partial sum.
		group.totalBytes =
			amount === null || group.totalBytes === null ? null : group.totalBytes + amount
		groups.set(key, group)
	}
	const preview: TerraPreview[] = []
	for (const group of groups.values()) {
		if (
			!v.is(BackupReportSchema, group.report) ||
			(group.totalBytes !== null && !Number.isSafeInteger(group.totalBytes))
		) {
			return Result.err(new ValidationError(`Report too large for ${group.report.computer}`))
		}
		preview.push({
			report: group.report,
			size_gb: group.totalBytes === null ? null : group.totalBytes / 1e9,
			matches: [],
		})
	}
	return Result.ok(preview)
}

export async function previewTerra(
	file: File,
	modified: number,
): Promise<Result<TerraPreview[], Error>> {
	try {
		const parsed = parseTerra(await file.text(), modified)
		if (Result.isError(parsed)) {
			return parsed
		}
		const names = [...new Set(parsed.value.map((item) => item.report.computer.toLowerCase()))]
		const matches = new Map<string, TerraTarget[]>()
		for (const kind of ['device', 'vm'] as const) {
			const table = kind === 'device' ? devices : virtual_machines
			const rows = await getDb()
				.select({
					id: table.id,
					name: table.name,
					tenant: tenants.name,
					modules: modulesOf(kind, sql`${table.id}`),
				})
				.from(table)
				.leftJoin(tenants, eq(tenants.id, table.tenant_id))
				.where(inArray(sql`lower(trim(${table.name}))`, names))
			for (const { modules, ...row } of rows) {
				const key = row.name.trim().toLowerCase()
				const targets = matches.get(key) ?? []
				targets.push({ ...row, kind, ...backupState(modules.backup) })
				matches.set(key, targets)
			}
		}
		for (const item of parsed.value) {
			item.matches = matches.get(item.report.computer.toLowerCase()) ?? []
		}
		return parsed
	} catch (error) {
		return Result.err(errOf(error))
	}
}

/** Upload and file time of the newest stored report; null before the first import. */
export async function lastTerraImport(): Promise<Result<TerraLastImport | null, Error>> {
	try {
		const uploaded = sql<number>`(${object_modules.data}->'report'->>'uploaded_at')::bigint`
		const [row] = await getDb()
			.select({
				uploaded_at: uploaded.mapWith(Number),
				file_modified: sql<
					number | null
				>`(${object_modules.data}->'report'->>'file_modified')::bigint`.mapWith(Number),
			})
			.from(object_modules)
			.where(sql`${object_modules.module} = 'backup' and ${uploaded} is not null`)
			.orderBy(sql`${uploaded} desc`)
			.limit(1)
		return Result.ok(
			row
				? {
						uploaded_at: row.uploaded_at,
						file_modified: Number.isFinite(row.file_modified)
							? row.file_modified
							: null,
					}
				: null,
		)
	} catch (error) {
		return Result.err(errOf(error))
	}
}

/** A device or VM of a tenant that is backed up with Terra Cloud. */
export interface TenantBackup {
	name: string
	/** The latest imported report; null before the first one. */
	report: BackupReport | null
}

/** Objects of the tenant in use (not decommissioned) with the backup module, by name. */
export async function tenantBackups(tenantId: number): Promise<Result<TenantBackup[], Error>> {
	try {
		const out: TenantBackup[] = []
		for (const table of [devices, virtual_machines]) {
			const owner =
				table === devices ? object_modules.device_id : object_modules.virtual_machine_id
			const rows = await getDb()
				.select({ name: table.name, data: object_modules.data })
				.from(table)
				.innerJoin(
					object_modules,
					and(eq(owner, table.id), eq(object_modules.module, 'backup')),
				)
				.where(and(eq(table.tenant_id, tenantId), ne(table.status, 'decommissioned')))
			for (const row of rows) {
				const report = (row.data as ModuleData).report
				out.push({
					name: row.name,
					report: typeof report === 'object' && !Array.isArray(report) ? report : null,
				})
			}
		}
		return Result.ok(out.sort((a, b) => a.name.localeCompare(b.name)))
	} catch (error) {
		return Result.err(errOf(error))
	}
}
