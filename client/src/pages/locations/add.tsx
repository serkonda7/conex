import { createSignal, type JSX } from 'solid-js'
import { create_location, fetch_locations, fetch_sites, type LocationType } from '../../api/tenancy'
import {
	DescriptionField,
	FormPage,
	NameField,
	row_options,
	SelectField,
} from '../../components/form'
import { t, tp } from '../../i18n'
import {
	type FormValues,
	is_add_another_submit,
	submit_form,
	text,
	useFormState,
} from '../../lib/form'
import { createRowsFor } from '../../lib/resource'
import { parseId, queryParam } from '../../lib/router'
import { newObjectTenantId, useNewObjectSites } from '../../lib/tenant_context'
import { DeskEmployeesField, deskEmployeeIds } from './desk_employees'
import { locationOptions } from './options'
import { LocationTypeField, storeyValue } from './storey'

/** /locations/add — NetBox-style location create form. */
export function LocationAddPage(): JSX.Element {
	const form = useFormState()
	const [name, setName] = createSignal('')
	const [siteId, setSiteId] = createSignal(queryParam('site'))
	const [locationType, setLocationType] = createSignal<LocationType>('other')
	const [parentId, setParentId] = createSignal(queryParam('parent'))
	const [storey, setStorey] = createSignal('')
	const [description, setDescription] = createSignal('')
	const [employeeValues, setEmployeeValues] = createSignal<string[]>([])

	// The tenant comes from the global tenant selection, which also limits the sites.
	const [sites] = createRowsFor(
		() => ({ tenant: newObjectTenantId() ?? undefined }),
		fetch_sites,
		form.setError,
	)
	// Parent options belong to a site, so they follow the site picker.
	const [parents] = createRowsFor(
		() => parseId(siteId()),
		(key: number) => fetch_locations({ site: [key] }),
		form.setError,
	)
	const siteOptions = useNewObjectSites(sites, siteId, handleSiteChange)

	/** The tenant of the picked site: the desk's employees come from it. */
	const tenantId = (): number | null =>
		sites()?.find((row) => row.id === parseId(siteId()))?.tenant_id ?? null

	function handleSiteChange(value: string): void {
		setSiteId(value)
		setParentId('')
		setEmployeeValues([])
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
					level: storeyValue(storey(), locationType()),
					description: text(description()),
					employee_ids: deskEmployeeIds(employeeValues(), locationType()),
				}),
			navigateTo: '/locations',
			onSuccess: is_add_another_submit(e)
				? (): void => {
						setName('')
						setEmployeeValues([])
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
			<LocationTypeField
				prefix="location"
				type={locationType()}
				onType={setLocationType}
				storey={storey()}
				onStorey={setStorey}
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
			<DeskEmployeesField
				id="location-employees"
				type={locationType()}
				tenantId={tenantId()}
				values={employeeValues()}
				onChange={setEmployeeValues}
				onError={form.setError}
			/>
			<DescriptionField
				id="location-description"
				value={description()}
				onInput={setDescription}
			/>
		</FormPage>
	)
}
