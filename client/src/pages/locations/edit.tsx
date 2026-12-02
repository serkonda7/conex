import { createSignal, type JSX, Show } from 'solid-js'
import {
	fetch_location,
	fetch_locations,
	fetch_site,
	fetch_tenants,
	type LocationRow,
	type LocationType,
	update_location,
} from '../../api/tenancy'
import {
	DescriptionField,
	FormPage,
	NameField,
	ReadOnlyField,
	SelectField,
	TenantSelectField,
} from '../../components/form'
import { t, tp } from '../../i18n'
import { locationTypeOptions } from '../../i18n/labels'
import { type FormValues, id_value, submit_form, text, useEntityForm } from '../../lib/form'
import { createRecord, createRows, createRowsFor } from '../../lib/resource'
import { parseId, useFormReturnRoute } from '../../lib/router'
import { locationOptions } from './options'
import { canHaveStorey, StoreyField, storeyValue } from './storey'

/** /locations/:id/edit — location edit form. Saves back to the list when opened from it, else to the detail page. */
export function LocationEditPage(props: { id: number }): JSX.Element {
	const [name, setName] = createSignal('')
	const [locationType, setLocationType] = createSignal<LocationType>('other')
	const [parentId, setParentId] = createSignal('')
	const [tenantId, setTenantId] = createSignal('')
	const [storey, setStorey] = createSignal('')
	const [description, setDescription] = createSignal('')
	const form = useEntityForm({
		id: props.id,
		load: fetch_location,
		fill: (row: LocationRow) => {
			setName(row.name)
			setLocationType(row.type)
			setParentId(id_value(row.parent_id))
			setTenantId(id_value(row.tenant_id))
			setStorey(row.level === null ? '' : String(row.level))
			setDescription(row.description ?? '')
		},
	})
	// The site is immutable; parent options stay within it.
	const siteId = (): number | undefined => form.record()?.site_id
	const [tenants] = createRows(fetch_tenants, form.setError)
	const [siblings] = createRowsFor(
		siteId,
		(key: number) => fetch_locations({ site: [key] }),
		form.setError,
	)
	const [site] = createRecord(siteId, fetch_site)

	const backTo = useFormReturnRoute('/locations', props.id)

	async function handleSave(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		await submit_form({
			form,
			name: name(),
			save: (values: FormValues) =>
				update_location(props.id, {
					name: values.name,
					type: locationType(),
					parent_id: parseId(parentId()),
					tenant_id: parseId(tenantId()),
					level: storeyValue(storey(), parentId(), locationType()),
					description: text(description()) ?? null,
				}),
			navigateTo: backTo(),
		})
	}

	return (
		<FormPage
			form={form}
			title={t('location.editTitle')}
			name={form.record()?.name}
			loadingText={t('location.loadingOne')}
			cancelTo={backTo()}
			onSubmit={handleSave}
		>
			<ReadOnlyField
				id="location-edit-site"
				label={tp('entity.site', 1)}
				value={site()?.name ?? id_value(siteId())}
				hint={t('location.siteImmutable')}
			/>
			<NameField
				id="location-edit-name"
				placeholder={t('location.namePlaceholder')}
				value={name()}
				onInput={setName}
				autofocus
			/>
			<SelectField
				id="location-edit-type"
				label={t('common.type')}
				required
				value={locationType()}
				onChange={(value: string): void => {
					setLocationType(value as LocationType)
				}}
				options={locationTypeOptions()}
			/>
			<SelectField
				id="location-edit-parent"
				label={t('site.parentLocation')}
				value={parentId()}
				onChange={setParentId}
				options={locationOptions(siblings() ?? [], props.id)}
				emptyLabel={t('site.topLevel')}
			/>
			<Show when={canHaveStorey(parentId(), locationType())}>
				<StoreyField id="location-edit-storey" value={storey()} onInput={setStorey} />
			</Show>
			<TenantSelectField
				id="location-edit-tenant"
				value={tenantId()}
				onChange={setTenantId}
				tenants={tenants()}
			/>
			<DescriptionField
				id="location-edit-description"
				value={description()}
				onInput={setDescription}
			/>
		</FormPage>
	)
}
