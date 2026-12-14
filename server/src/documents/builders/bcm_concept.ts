/**
 * The BCM concept (emergency concept) of one tenant: its hand-written chapters
 * with the critical systems, contacts, escalation matrix and service levels.
 */
import { Result } from 'better-result'
import {
	type Block,
	DOCUMENT_LOCALE,
	type DocumentModel,
	type DocumentOptions,
	type DocumentText,
} from 'shared/src/documents'
import { type ServiceWindow, WEEKDAYS } from 'shared/src/schemas'
import { getServiceLevel, listPriorities } from '../../db/service_catalog'
import type { BuildContext } from '../registry'
import {
	type Chapter,
	type Continuity,
	chapterBlocks,
	contactsBlock,
	continuityDocument,
	duration,
	key,
	loadContinuity,
	notice,
	phoneNumber,
	restoreOrder,
	systemRole,
	systemType,
	table,
} from './continuity'
import { NONE } from './rack_sheet'

function criticalSystems(data: Continuity): Block[] {
	if (data.planned.length === 0) {
		return []
	}
	return [
		{
			type: 'section',
			heading: key('document.criticalSystems'),
			level: 2,
			toc: true,
			blocks: [
				notice('document.criticalSystemsNotice'),
				table(
					[
						'document.restoreOrderShort',
						'document.backupSystem',
						'common.type',
						'entity.deviceRole.one',
						'document.rto',
						'document.rpo',
					],
					data.planned.map((system) => [
						restoreOrder(system.plan),
						system.item.name,
						systemType(system),
						systemRole(system),
						duration(system.plan.rto_minutes),
						duration(system.plan.rpo_minutes),
					]),
				),
				notice('document.rtoRpoLegend'),
			],
		},
	]
}

/** The data has no escalation levels: the contact persons, by name. */
function escalationMatrix(data: Continuity): Block[] {
	if (data.contacts.length === 0) {
		return []
	}
	const numbers = (contact: Continuity['contacts'][number], mobile: boolean): string =>
		contact.phones
			.filter((phone) => (phone.type === 'mobile') === mobile)
			.map((phone) => phoneNumber(data, phone))
			.join(', ') || NONE
	return [
		{
			type: 'section',
			heading: key('document.escalationMatrix'),
			level: 2,
			toc: true,
			blocks: [
				notice('document.escalationNotice'),
				table(
					[
						'common.name',
						'document.function',
						'document.phone',
						'document.mobile',
						'document.emails',
					],
					data.contacts.map((contact) => [
						contact.employee_name,
						contact.title ?? NONE,
						numbers(contact, false),
						numbers(contact, true),
						contact.emails.map((email) => email.address).join(', ') || NONE,
					]),
				),
			],
		},
	]
}

/** `Mo–Fr 08:00–17:00, Sa 09:00–12:00`. */
function serviceHours(windows: readonly ServiceWindow[]): DocumentText {
	if (windows.length === 0) {
		return NONE
	}
	// 2024-01-01 was a Monday, so day N falls on January N.
	const weekday = (day: number): string =>
		new Intl.DateTimeFormat(DOCUMENT_LOCALE, {
			weekday: 'short',
			timeZone: 'UTC',
		}).format(new Date(Date.UTC(2024, 0, day)))
	const byDay = new Map(windows.map((window) => [window.day, window]))
	const groups: { first: number; last: number; time: string }[] = []
	for (const day of WEEKDAYS) {
		const window = byDay.get(day)
		if (!window) {
			continue
		}
		const time = window.from === '' ? '00:00–24:00' : `${window.from}–${window.to}`
		const previous = groups.at(-1)
		if (previous && previous.last === day - 1 && previous.time === time) {
			previous.last = day
		} else {
			groups.push({ first: day, last: day, time })
		}
	}
	return groups
		.map(({ first, last, time }) => {
			const days = first === last ? weekday(first) : `${weekday(first)}–${weekday(last)}`
			return `${days} ${time}`
		})
		.join(', ')
}

/** The service levels of the tenant's contracted bundles; `[]` without contracts. */
async function serviceLevels(data: Continuity): Promise<Result<Chapter[], Error>> {
	const bundles = data.tenant.bundles
	if (bundles.length === 0) {
		return Result.ok([])
	}
	const priorities = await listPriorities({
		search: '',
		page: 1,
		limit: 1000,
		sort: 'rank',
		order: 'asc',
	})
	const overview: DocumentText[][] = []
	const sections: Block[] = []
	const done = new Set<number>()
	for (const bundle of bundles) {
		const level = await getServiceLevel(bundle.service_level_id)
		if (Result.isError(level)) {
			return level
		}
		const { id, name, service_hours, holiday_region, targets } = level.value
		overview.push([
			bundle.managed_bundle_name,
			name,
			serviceHours(service_hours),
			holiday_region ? { label: 'holiday_region', value: holiday_region } : NONE,
		])
		if (done.has(id)) {
			continue
		}
		done.add(id)
		const rows = priorities.items.flatMap((priority): DocumentText[][] => {
			const target = targets.find((t) => t.priority_id === priority.id)
			return target
				? [
						[
							priority.name,
							duration(target.response_minutes),
							target.resolution_minutes === null
								? key('document.bestEffort')
								: duration(target.resolution_minutes),
							key(
								target.around_the_clock
									? 'document.aroundTheClock'
									: 'document.withinServiceHours',
							),
						],
					]
				: []
		})
		if (rows.length > 0) {
			sections.push({
				type: 'section',
				heading: name,
				level: 2,
				blocks: [
					table(
						[
							'document.priority',
							'document.responseTime',
							'document.resolutionTime',
							'document.clock',
						],
						rows,
					),
				],
			})
		}
	}
	return Result.ok([
		{
			heading: 'document.serviceLevels',
			blocks: [
				table(
					[
						'document.managedBundle',
						'document.serviceLevel',
						'document.serviceHours',
						'document.holidays',
					],
					overview,
				),
				...sections,
			],
		},
	])
}

/** Recovery strategy with the pointer to the restore order in the backup plan. */
function recovery(data: Continuity): Chapter[] {
	// Only systems with an agreed order form the sequence.
	const ordered = data.planned.filter((system) => system.plan.restore_order !== null)
	return chapterBlocks(
		data,
		'recovery_strategy',
		ordered.length > 0
			? [
					{
						type: 'notice',
						tone: 'info',
						text: key('document.restoreOrderReference', {
							systems: ordered.map((system) => system.item.name).join(' → '),
						}),
					},
				]
			: [],
	)
}

export async function buildBcmConcept(
	id: number,
	options: DocumentOptions,
	context: BuildContext,
): Promise<Result<DocumentModel, Error>> {
	const loaded = await loadContinuity(id, 'bcm_concept', options, context)
	if (Result.isError(loaded)) {
		return loaded
	}
	const data = loaded.value
	const levels = await serviceLevels(data)
	if (Result.isError(levels)) {
		return levels
	}
	const chapters: Chapter[] = [
		...chapterBlocks(data, 'introduction'),
		...chapterBlocks(data, 'scope'),
		...chapterBlocks(data, 'critical_processes', criticalSystems(data)),
		...chapterBlocks(data, 'emergency_organisation', [contactsBlock(data)]),
		...chapterBlocks(data, 'escalation', escalationMatrix(data)),
		...recovery(data),
		...chapterBlocks(data, 'communication'),
		...levels.value,
		...chapterBlocks(data, 'tests_and_reviews'),
	]
	return Result.ok(
		continuityDocument(data, {
			kind: 'bcm_concept',
			title: 'document.bcmConcept',
			missing: 'document.bcmNoTexts',
			chapters,
		}),
	)
}
