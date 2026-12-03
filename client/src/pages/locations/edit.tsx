import { createEffect, createSignal, type JSX } from 'solid-js'
import {
	fetch_location,
	fetch_location_employees,
	fetch_locations,
	fetch_site,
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
} from '../../components/form'
import { t, tp } from '../../i18n'
import { type FormValues, id_value, submit_form, text, useEntityForm } from '../../lib/form'
import { createRecord, createRowsFor } from '../../lib/resource'
import { parseId, useFormReturnRoute } from '../../lib/router'
import { DeskEmployeesField, deskEmployeeIds } from './desk_employees'
import { locationOptions } from './options'
import { LocationTypeField, storeyValue } from './storey'

/** /locations/:id/edit — location edit form. Saves back to the list when opened from it, else to the detail page. */
export function LocationEditPage(props: { id: number }): JSX.Element {
	const [name, setName] = createSignal('')
	const [locationType, setLocationType] = createSignal<LocationType>('other')
	const [parentId, setParentId] = createSignal('')
	const [storey, setStorey] = createSignal('')
	const [description, setDescription] = createSignal('')
	const [employeeValues, setEmployeeValues] = createSignal<string[]>([])
	const form = useEntityForm({
		id: props.id,
		load: fetch_location,
		fill: (row: LocationRow) => {
			setName(row.name)
			setLocationType(row.type)
			setParentId(id_value(row.parent_id))
			setStorey(row.level === null ? '' : String(row.level))
			setDescription(row.description ?? '')
		},
	})
	// The site is immutable; parent options stay within it.
	const siteId = (): number | undefined => form.record()?.site_id
	const [siblings] = createRowsFor(
		siteId,
		(key: number) => fetch_locations({ site: [key] }),
		form.setError,
	)
	const [site] = createRecord(siteId, fetch_site)
	// The employees at the desk; the list replaces them on save.
	const [employees] = createRowsFor(
		() => (form.record()?.type === 'desk' ? props.id : null),
		fetch_location_employees,
		form.setError,
	)
	createEffect(() => {
		setEmployeeValues((employees() ?? []).map((row) => String(row.id)))
	})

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
					level: storeyValue(storey(), locationType()),
					description: text(description()) ?? null,
					// Not before the employees are known: the list replaces them.
					employee_ids: employees.loading
						? undefined
						: deskEmployeeIds(employeeValues(), locationType()),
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
			/>
			<NameField
				id="location-edit-name"
				placeholder={t('location.namePlaceholder')}
				value={name()}
				onInput={setName}
				autofocus
			/>
			<LocationTypeField
				prefix="location-edit"
				type={locationType()}
				onType={setLocationType}
				storey={storey()}
				onStorey={setStorey}
			/>
			<SelectField
				id="location-edit-parent"
				label={t('site.parentLocation')}
				value={parentId()}
				onChange={setParentId}
				options={locationOptions(siblings() ?? [], props.id)}
				emptyLabel={t('site.topLevel')}
			/>
			<DeskEmployeesField
				id="location-edit-employees"
				type={locationType()}
				tenantId={form.record()?.tenant_id ?? null}
				values={employeeValues()}
				onChange={setEmployeeValues}
				onError={form.setError}
			/>
			<DescriptionField
				id="location-edit-description"
				value={description()}
				onInput={setDescription}
			/>
		</FormPage>
	)
}
