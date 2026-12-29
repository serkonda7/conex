import { createSignal, type JSX } from 'solid-js'
import { fetch_sites } from '../../api/tenancy'
import { create_vlan, fetch_vlan, update_vlan, type VlanRow } from '../../api/vlans'
import {
	CommentsField,
	DescriptionField,
	FormPage,
	NameField,
	row_options,
	SelectField,
	TextField,
} from '../../components/form'
import { t, tp } from '../../i18n'
import { type FormValues, id_value, submit_entity_form, text, useEntityForm } from '../../lib/form'
import { createRowsFor } from '../../lib/resource'
import { parseId, queryParam, useFormReturnRoute } from '../../lib/router'
import { newObjectTenantId } from '../../lib/tenant_context'

/** The fields both forms send; a create adds the top-bar tenant. */
interface VlanBody {
	vid: number
	name: string
	site_id: number | null
	description?: string
	comments?: string
}

/** VLAN create (`id` omitted) or edit form. The tenant is fixed after create. */
function VlanForm(props: { id?: number }): JSX.Element {
	const [vid, setVid] = createSignal('')
	const [name, setName] = createSignal(queryParam('name'))
	const [siteId, setSiteId] = createSignal(queryParam('site'))
	const [description, setDescription] = createSignal('')
	const [comments, setComments] = createSignal('')
	const form = useEntityForm({
		id: props.id,
		load: fetch_vlan,
		fill: (row: VlanRow) => {
			setVid(String(row.vid))
			setName(row.name)
			setSiteId(id_value(row.site_id))
			setDescription(row.description ?? '')
			setComments(row.comments ?? '')
		},
	})
	const tenantId = (): number | null =>
		form.editing ? (form.record()?.tenant_id ?? null) : newObjectTenantId()
	const [sites] = createRowsFor(
		() => tenantId() ?? undefined,
		(tenant: number) => fetch_sites({ tenant }),
		form.setError,
	)
	const prefix = form.editing ? 'vlan-edit' : 'vlan'
	const backTo = useFormReturnRoute('/vlans', props.id)

	function validate(): string | null {
		const n = Number(vid().trim())
		return Number.isInteger(n) && n >= 1 && n <= 4094 ? null : t('wireless.vlanInvalid')
	}

	async function handleSubmit(e: SubmitEvent): Promise<void> {
		await submit_entity_form(e, {
			form,
			name: name(),
			validate,
			body: (values: FormValues): VlanBody => ({
				vid: Number(vid()),
				name: values.name,
				site_id: parseId(siteId()),
				description: text(description()),
				comments: text(comments()),
			}),
			create: (input: VlanBody) =>
				create_vlan({ ...input, tenant_id: newObjectTenantId() ?? undefined }),
			update: update_vlan,
			navigateTo: backTo(),
			reset: () => {
				setVid('')
				setName('')
			},
		})
	}

	return (
		<FormPage
			form={form}
			title={form.editing ? t('vlan.editTitle') : t('vlan.addTitle')}
			name={form.record()?.name}
			loadingText={t('vlan.loadingOne')}
			cancelTo={backTo()}
			tenant="required"
			onSubmit={handleSubmit}
		>
			<TextField
				id={`${prefix}-vid`}
				label={t('vlan.vid')}
				value={vid()}
				onInput={setVid}
				type="number"
				min={1}
				max={4094}
				inputmode="numeric"
				required
				autofocus
			/>
			<NameField
				id={`${prefix}-name`}
				placeholder={t('vlan.namePlaceholder')}
				value={name()}
				onInput={setName}
			/>
			<SelectField
				id={`${prefix}-site`}
				label={tp('entity.site', 1)}
				value={siteId()}
				onChange={setSiteId}
				options={row_options(sites() ?? [])}
				emptyLabel={t('subnet.allSites')}
			/>
			<DescriptionField
				id={`${prefix}-description`}
				value={description()}
				onInput={setDescription}
			/>
			<CommentsField id={`${prefix}-comments`} value={comments()} onInput={setComments} />
		</FormPage>
	)
}

/** /vlans/add — VLAN create form. */
export function VlanAddPage(): JSX.Element {
	return <VlanForm />
}

/** /vlans/:id/edit — VLAN edit form. */
export function VlanEditPage(props: { id: number }): JSX.Element {
	return <VlanForm id={props.id} />
}
