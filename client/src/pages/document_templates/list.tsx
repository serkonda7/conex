import type { JSX } from 'solid-js'
import {
	type DocumentTemplateListRow,
	type DocumentTemplateSort,
	delete_document_template,
	fetch_document_templates,
} from '../../api/document_templates'
import { descriptionColumn } from '../../components/data_table'
import { EntityListPage, useEntityList } from '../../components/list_page'
import { t, tp } from '../../i18n'
import { exportedPer } from './common'

/**
 * /document-templates — the customer documents technicians define: search,
 * sortable columns, and icon actions with delete in a row menu.
 */
export function DocumentTemplatesPage(): JSX.Element {
	const list = useEntityList({
		noun: 'noun.documentTemplate',
		sort: 'name' as DocumentTemplateSort,
		fetch: fetch_document_templates,
		remove: delete_document_template,
	})

	return (
		<EntityListPage
			list={list}
			title={tp('entity.documentTemplate', 2)}
			addHref="/document-templates/add"
			columns={[
				{
					key: 'name',
					label: t('common.name'),
					sortable: true,
					getValue: (r: DocumentTemplateListRow): JSX.Element => (
						<a href={`/document-templates/${r.id}`}>{r.name}</a>
					),
				},
				{
					key: 'exported-per',
					label: t('docTemplate.exportedPer'),
					getValue: (r: DocumentTemplateListRow): string => exportedPer(r.sections),
				},
				{
					key: 'sections',
					label: t('docTemplate.sections'),
					getValue: (r: DocumentTemplateListRow): string => String(r.section_count),
				},
				{
					key: 'tenants',
					label: t('docTemplate.customersWithTexts'),
					getValue: (r: DocumentTemplateListRow): string => String(r.tenant_count),
				},
				descriptionColumn({ sortable: true }),
			]}
			columnsKey="document-templates"
			rowName={(r: DocumentTemplateListRow): string => r.name}
			editHref={(r: DocumentTemplateListRow): string => `/document-templates/${r.id}/edit`}
			emptyText={t('docTemplate.empty')}
		/>
	)
}
