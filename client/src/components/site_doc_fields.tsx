/** Options only the site documentation has. */
import {
	ELEVATION_OPTIONS,
	SITE_DOC_DEFAULT_DAYS,
	SITE_DOC_SECTIONS,
	type SiteDocSection,
} from 'shared/src/documents'
import { createEffect, createSignal, type JSX, Show } from 'solid-js'
import { type MessageKey, t } from '../i18n'
import { can } from '../lib/session'
import { MultiSelectField, SelectField, TextField } from './form'

const SECTION_LABELS: Record<SiteDocSection, MessageKey> = {
	contacts: 'document.contactsSection',
	locations: 'document.locations',
	rooms: 'document.roomsSection',
	inventory: 'document.inventory',
	cabling: 'document.cabling',
	vms: 'document.vms',
	changes: 'document.appendix',
}

const ELEVATION_LABELS: Record<(typeof ELEVATION_OPTIONS)[number], MessageKey> = {
	both: 'document.elevationsBoth',
	front: 'document.elevationsFront',
}

export function SiteDocFields(props: {
	/** The options as query parameters. */
	on_change: (query: Record<string, string>) => void
}): JSX.Element {
	const [sections, setSections] = createSignal<string[]>([...SITE_DOC_SECTIONS])
	const [elevations, setElevations] = createSignal('both')
	const [days, setDays] = createSignal(String(SITE_DOC_DEFAULT_DAYS))
	createEffect(() =>
		props.on_change({
			sections: sections().join(','),
			elevations: elevations(),
			days: String(Number(days()) || SITE_DOC_DEFAULT_DAYS),
		}),
	)
	return (
		<>
			<MultiSelectField
				id="print-sections"
				label={t('print.sections')}
				values={sections()}
				onChange={setSections}
				options={SITE_DOC_SECTIONS.map((value) => ({
					value,
					label: t(SECTION_LABELS[value]),
				}))}
			/>
			<SelectField
				id="print-elevations"
				label={t('print.elevations')}
				value={elevations()}
				onChange={setElevations}
				options={ELEVATION_OPTIONS.map((value) => ({
					value,
					label: t(ELEVATION_LABELS[value]),
				}))}
			/>
			<Show when={can('changelog.view')}>
				<TextField
					id="print-days"
					label={t('print.changeDays')}
					value={days()}
					onInput={(value: string) => setDays(value.replace(/\D/g, '').slice(0, 4))}
				/>
			</Show>
		</>
	)
}
