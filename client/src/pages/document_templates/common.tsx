/**
 * What the document template pages share: the names and explanations of the
 * data blocks and text modes, and the reference of placeholders.
 */
import {
	DOCUMENT_DATA_BLOCKS,
	DOCUMENT_TOKENS,
	type DocumentDataBlock,
	type DocumentTemplateSection,
	type DocumentTextMode,
	type DocumentToken,
	templateNeeds,
} from 'shared/src/documents'
import { For, type JSX } from 'solid-js'
import type { MessageKey } from '../../i18n'
import { t, tp } from '../../i18n'

export const BLOCK_LABELS: Record<DocumentDataBlock, MessageKey> = {
	tenant_info: 'docTemplate.block.tenant_info',
	contacts: 'docTemplate.block.contacts',
	escalation_matrix: 'docTemplate.block.escalation_matrix',
	restore_plans: 'docTemplate.block.restore_plans',
	restore_order: 'docTemplate.block.restore_order',
	backup_status: 'docTemplate.block.backup_status',
	service_levels: 'docTemplate.block.service_levels',
	revisions: 'docTemplate.block.revisions',
	signatures: 'docTemplate.block.signatures',
	export_info: 'docTemplate.block.export_info',
	site_info: 'docTemplate.block.site_info',
	site_locations: 'docTemplate.block.site_locations',
	site_rooms: 'docTemplate.block.site_rooms',
	site_inventory: 'docTemplate.block.site_inventory',
	site_cabling: 'docTemplate.block.site_cabling',
	site_vms: 'docTemplate.block.site_vms',
	site_changes: 'docTemplate.block.site_changes',
	report_summary: 'docTemplate.block.report_summary',
	report_tickets: 'docTemplate.block.report_tickets',
	report_backup: 'docTemplate.block.report_backup',
	report_billing: 'docTemplate.block.report_billing',
	report_changes: 'docTemplate.block.report_changes',
	report_sync: 'docTemplate.block.report_sync',
}

/** What each block prints and where its data comes from. */
export const BLOCK_HINTS: Record<DocumentDataBlock, MessageKey> = {
	tenant_info: 'docTemplate.blockHint.tenant_info',
	contacts: 'docTemplate.blockHint.contacts',
	escalation_matrix: 'docTemplate.blockHint.escalation_matrix',
	restore_plans: 'docTemplate.blockHint.restore_plans',
	restore_order: 'docTemplate.blockHint.restore_order',
	backup_status: 'docTemplate.blockHint.backup_status',
	service_levels: 'docTemplate.blockHint.service_levels',
	revisions: 'docTemplate.blockHint.revisions',
	signatures: 'docTemplate.blockHint.signatures',
	export_info: 'docTemplate.blockHint.export_info',
	site_info: 'docTemplate.blockHint.site_info',
	site_locations: 'docTemplate.blockHint.site_locations',
	site_rooms: 'docTemplate.blockHint.site_rooms',
	site_inventory: 'docTemplate.blockHint.site_inventory',
	site_cabling: 'docTemplate.blockHint.site_cabling',
	site_vms: 'docTemplate.blockHint.site_vms',
	site_changes: 'docTemplate.blockHint.site_changes',
	report_summary: 'docTemplate.blockHint.report_summary',
	report_tickets: 'docTemplate.blockHint.report_tickets',
	report_backup: 'docTemplate.blockHint.report_backup',
	report_billing: 'docTemplate.blockHint.report_billing',
	report_changes: 'docTemplate.blockHint.report_changes',
	report_sync: 'docTemplate.blockHint.report_sync',
}

export const TEXT_MODE_LABELS: Record<DocumentTextMode, MessageKey> = {
	tenant: 'docTemplate.text.tenant',
	fixed: 'docTemplate.text.fixed',
	none: 'docTemplate.text.none',
}

export const TOKEN_HINTS: Record<DocumentToken, MessageKey> = {
	'tenant.name': 'docTemplate.token.tenant.name',
	'tenant.customer_number': 'docTemplate.token.tenant.customer_number',
	'tenant.phone': 'docTemplate.token.tenant.phone',
	'tenant.email': 'docTemplate.token.tenant.email',
	'tenant.website': 'docTemplate.token.tenant.website',
	'document.title': 'docTemplate.token.document.title',
	author: 'docTemplate.token.author',
	today: 'docTemplate.token.today',
}

/** The placeholders for the Markdown editor's menu. */
export const tokenPlaceholders = (): { name: string; hint: string }[] =>
	DOCUMENT_TOKENS.map((name: DocumentToken) => ({ name, hint: t(TOKEN_HINTS[name]) }))

/** Placeholders and fill-in fields, as a definition list. */
export function TokenReference(): JSX.Element {
	return (
		<dl class="doc-template-reference">
			<For each={DOCUMENT_TOKENS}>
				{(token: DocumentToken) => (
					<>
						<dt>
							<code>{`{{${token}}}`}</code>
						</dt>
						<dd>{t(TOKEN_HINTS[token])}</dd>
					</>
				)}
			</For>
			<dt>
				<code>{t('docTemplate.openFieldExample')}</code>
			</dt>
			<dd>{t('docTemplate.openFieldHint')}</dd>
		</dl>
	)
}

/** The data blocks with what they print. */
export function BlockReference(): JSX.Element {
	return (
		<dl class="doc-template-reference">
			<For each={DOCUMENT_DATA_BLOCKS}>
				{(block: DocumentDataBlock) => (
					<>
						<dt>{t(BLOCK_LABELS[block])}</dt>
						<dd>{t(BLOCK_HINTS[block])}</dd>
					</>
				)}
			</For>
		</dl>
	)
}

/** What one export of a template covers: `Site`, `Tenant, Month`, … */
export function exportedPer(sections: readonly DocumentTemplateSection[]): string {
	const needs = templateNeeds(sections)
	return [
		tp(needs.site ? 'entity.site' : 'entity.tenant', 1),
		...(needs.period ? [t('print.month')] : []),
	].join(', ')
}

/** `1`, `1.1`, … for the sections as the document numbers them (empty ones included). */
export function sectionNumbers(sections: readonly DocumentTemplateSection[]): string[] {
	let chapter = 0
	let sub = 0
	return sections.map((section: DocumentTemplateSection) => {
		if (section.level === 1 || chapter === 0) {
			chapter += 1
			sub = 0
			return String(chapter)
		}
		sub += 1
		return `${chapter}.${sub}`
	})
}
