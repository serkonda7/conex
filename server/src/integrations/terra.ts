import { Result } from 'better-result'
import { eq, inArray, sql } from 'drizzle-orm'
import {
	type BackupReport,
	BackupReportSchema,
	type TerraPreview,
	type TerraTarget,
} from 'shared/src/schemas'
import * as v from 'valibot'
import { getDb } from '../db/connection'
import { ValidationError } from '../db/errors'
import { errOf } from '../db/list'
import { modulesOf } from '../db/object_modules'
import { devices, tenants, virtual_machines } from '../schema'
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

export function parseTerra(text: string): Result<TerraPreview[], Error> {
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
			report: { computer, site, parent, uploaded_at, jobs: [] as BackupReport['jobs'] },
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

export async function previewTerra(file: File): Promise<Result<TerraPreview[], Error>> {
	try {
		const parsed = parseTerra(await file.text())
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
				const size = modules.backup?.size_gb
				targets.push({ ...row, kind, size_gb: typeof size === 'number' ? size : null })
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
