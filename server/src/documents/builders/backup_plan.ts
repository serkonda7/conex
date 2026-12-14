/**
 * The backup and restore plan of one tenant: its hand-written chapters around
 * the systems with their restore data and the latest imported backup status.
 */
import { Result } from 'better-result'
import type { Block, DocumentModel, DocumentOptions, DocumentText } from 'shared/src/documents'
import type { BackupReport } from 'shared/src/schemas'
import type { BuildContext } from '../registry'
import {
	type Chapter,
	type Continuity,
	chapterBlocks,
	contactsBlock,
	continuityDocument,
	duration,
	formatDate,
	key,
	loadContinuity,
	notice,
	restoreOrder,
	type System,
	subsection,
	systemRole,
	systemType,
	table,
} from './continuity'
import { NONE } from './rack_sheet'

const hasBackup = (system: System): boolean => system.item.modules.backup !== undefined

function reportOf(system: System): BackupReport | null {
	const report = system.item.modules.backup?.report
	return typeof report === 'object' ? report : null
}

function systemsChapter(data: Continuity): Chapter {
	const unplanned = data.systems.filter((system) => system.plan === null && hasBackup(system))
	const blocks: Block[] = [
		table(
			[
				'document.restoreOrderShort',
				'document.backupSystem',
				'common.type',
				'entity.deviceRole.one',
				'document.rto',
				'document.rpo',
				'document.whoToCall',
				'document.remarks',
			],
			data.planned.map((system) => [
				restoreOrder(system.plan),
				system.item.name,
				systemType(system),
				systemRole(system),
				duration(system.plan.rto_minutes),
				duration(system.plan.rpo_minutes),
				system.plan.contact ?? NONE,
				system.plan.notes ?? NONE,
			]),
			'document.noRestorePlans',
		),
		...(data.planned.length > 0 ? [notice('document.rtoRpoLegend')] : []),
	]
	if (unplanned.length > 0) {
		blocks.push(
			subsection('document.unplannedSystems', [
				notice('document.unplannedNotice', 'warning'),
				table(
					['document.backupSystem', 'common.type', 'entity.deviceRole.one'],
					unplanned.map((system) => [
						system.item.name,
						systemType(system),
						systemRole(system),
					]),
				),
			]),
		)
	}
	return { heading: 'document.systemsOverview', blocks }
}

/** Only when at least one system has an imported report. */
function backupStatusChapter(data: Continuity): Chapter[] {
	const backedUp = data.systems.filter(hasBackup)
	if (!backedUp.some((system) => reportOf(system) !== null)) {
		return []
	}
	const rows = backedUp.flatMap((system): DocumentText[][] => {
		const report = reportOf(system)
		if (!report) {
			return [[system.item.name, NONE, key('document.noBackupReport'), NONE, NONE]]
		}
		const imported = formatDate(
			data,
			new Date((report.file_modified ?? report.uploaded_at) * 1000),
		)
		return report.jobs.map((job) => [
			system.item.name,
			`${job.name} (${job.type})`,
			job.status || NONE,
			job.completed || NONE,
			imported,
		])
	})
	return [
		{
			heading: 'document.backupStatusSection',
			blocks: [
				notice('document.backupStatusBasis'),
				table(
					[
						'document.backupSystem',
						'document.backupJob',
						'document.backupStatus',
						'document.lastBackup',
						'document.reportDate',
					],
					rows,
				),
			],
		},
	]
}

function orderChapter(data: Continuity): Chapter[] {
	if (data.planned.length === 0) {
		return []
	}
	return [
		{
			heading: 'document.restoreOrder',
			blocks: [
				notice('document.restoreOrderNotice'),
				table(
					[
						'document.restoreOrderShort',
						'document.backupSystem',
						'common.type',
						'document.rto',
						'document.whoToCall',
					],
					data.planned.map((system) => [
						restoreOrder(system.plan),
						system.item.name,
						systemType(system),
						duration(system.plan.rto_minutes),
						system.plan.contact ?? NONE,
					]),
				),
			],
		},
	]
}

export async function buildBackupPlan(
	id: number,
	options: DocumentOptions,
	context: BuildContext,
): Promise<Result<DocumentModel, Error>> {
	const loaded = await loadContinuity(id, 'backup_plan', options, context)
	if (Result.isError(loaded)) {
		return loaded
	}
	const data = loaded.value
	return Result.ok(
		continuityDocument(data, {
			kind: 'backup_plan',
			title: 'document.backupPlan',
			missing: 'document.backupPlanNoTexts',
			chapters: [
				...chapterBlocks(data, 'introduction'),
				...chapterBlocks(data, 'backup_strategy'),
				systemsChapter(data),
				...backupStatusChapter(data),
				...orderChapter(data),
				...chapterBlocks(data, 'restore_procedure'),
				{ heading: 'document.contactsSection', blocks: [contactsBlock(data)] },
				...chapterBlocks(data, 'notes'),
			],
		}),
	)
}
