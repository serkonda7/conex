import { createSignal, type JSX, Show } from 'solid-js'
import { create_location, fetch_locations, fetch_sites, type LocationType } from '../../api/tenancy'
import {
	DescriptionField,
	FormPage,
	NameField,
	row_options,
	SelectField,
} from '../../components/form'
import { t, tp } from '../../i18n'
import { locationTypeOptions } from '../../i18n/labels'
import {
	type FormValues,
	is_add_another_submit,
	submit_form,
	text,
	useFormState,
} from '../../lib/form'
import { createRows, createRowsFor } from '../../lib/resource'
import { parseId, queryParam } from '../../lib/router'
import { newObjectTenantId, useNewObjectSites } from '../../lib/tenant_context'
import { locationOptions } from './options'
import { canHaveStorey, StoreyField, storeyValue } from './storey'

/** /locations/add — NetBox-style location create form. */
export function LocationAddPage(): JSX.Element {
	const form = useFormState()
	const [name, setName] = createSignal('')
	const [siteId, setSiteId] = createSignal(queryParam('site'))
	const [locationType, setLocationType] = createSignal<LocationType>('other')
	const [parentId, setParentId] = createSignal(queryParam('parent'))
	const [storey, setStorey] = createSignal('')
	const [description, setDescription] = createSignal('')

	const [sites] = createRows(fetch_sites, form.setError)
	// Parent options belong to a site, so they follow the site picker.
	const [parents] = createRowsFor(
		() => parseId(siteId()),
		(key: number) => fetch_locations({ site: [key] }),
		form.setError,
	)
	// The tenant comes from the global tenant selection, which also limits the sites.
	const siteOptions = useNewObjectSites(sites, siteId, handleSiteChange)

	function handleSiteChange(value: string): void {
		setSiteId(value)
		setParentId('')
	}

	async function handleCreate(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		await submit_form({
			form,
			name: name(),
			validate: () => (parseId(siteId()) === null ? t('location.selectSiteFirst') : null),
			save: (values: FormValues) =>
				create_location({
					name: values.name,
					type: locationType(),
					site_id: Number(siteId()),
					parent_id: parseId(parentId()),
					tenant_id: newObjectTenantId(),
					level: storeyValue(storey(), parentId(), locationType()),
					description: text(description()),
				}),
			navigateTo: '/locations',
			onSuccess: is_add_another_submit(e)
				? (): void => {
						setName('')
					}
				: undefined,
		})
	}

	return (
		<FormPage
			form={form}
			title={t('location.addTitle')}
			cancelTo="/locations"
			tenant="required"
			onSubmit={handleCreate}
		>
			<NameField
				id="location-name"
				placeholder={t('location.namePlaceholder')}
				value={name()}
				onInput={setName}
				autofocus
			/>
			<SelectField
				id="location-type"
				label={t('common.type')}
				required
				value={locationType()}
				onChange={(value: string): void => {
					setLocationType(value as LocationType)
				}}
				options={locationTypeOptions()}
			/>
			<SelectField
				id="location-site"
				label={tp('entity.site', 1)}
				required
				value={siteId()}
				onChange={handleSiteChange}
				options={row_options(siteOptions())}
				emptyLabel={t('location.sitePlaceholder')}
			/>
			<SelectField
				id="location-parent"
				label={t('site.parentLocation')}
				value={parentId()}
				disabled={siteId() === ''}
				onChange={setParentId}
				options={locationOptions(parents() ?? [])}
				emptyLabel={t('site.topLevel')}
			/>
			<Show when={canHaveStorey(parentId(), locationType())}>
				<StoreyField id="location-storey" value={storey()} onInput={setStorey} />
			</Show>
			<DescriptionField
				id="location-description"
				value={description()}
				onInput={setDescription}
			/>
		</FormPage>
	)
}
