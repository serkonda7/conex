import type { Result } from 'better-result'
import type { TenantGroupCreate } from 'shared/src/types'
import { createEffect, createSignal, type JSX } from 'solid-js'
import {
	create_tenant_group,
	fetch_tenant_group,
	fetch_tenant_groups,
	fetch_tenants,
	type TenantGroupRow,
	update_tenant_group,
} from '../../api/tenancy'
import {
	CommentsField,
	DescriptionField,
	type FormOption,
	FormPage,
	MultiSelectField,
	NameField,
} from '../../components/form'
import { t, tp } from '../../i18n'
import {
	type Cleared,
	type FormValues,
	submit_entity_form,
	text,
	useEntityForm,
} from '../../lib/form'
import { createRows, createRowsFor } from '../../lib/resource'
import { useFormReturnRoute } from '../../lib/router'
import { refreshTenantContext } from '../../lib/tenant_context'

/** Tenant group create (`id` omitted) or edit form. */
function TenantGroupForm(props: { id?: number }): JSX.Element {
	const [name, setName] = createSignal('')
	const [description, setDescription] = createSignal('')
	const [comments, setComments] = createSignal('')
	const [tenantValues, setTenantValues] = createSignal<string[]>([])
	const form = useEntityForm({
		id: props.id,
		load: fetch_tenant_group,
		fill: (row: TenantGroupRow) => {
			setName(row.name)
			setDescription(row.description ?? '')
			setComments(row.comments ?? '')
		},
	})
	const [allTenants] = createRows(fetch_tenants, form.setError)
	const [groups] = createRows(fetch_tenant_groups, form.setError)
	/** Tenants, each in another group with that group's name as detail. */
	const tenantOptions = (): FormOption[] => {
		const groupNames = new Map((groups() ?? []).map((g) => [g.id, g.name]))
		return (allTenants() ?? []).map((row) => {
			const group = row.tenant_group_id
			return {
				value: row.id,
				label: row.name,
				detail: group !== null && group !== props.id ? (groupNames.get(group) ?? '') : '',
			}
		})
	}
	// The group's tenants; the selection replaces them on save.
	const [members] = createRowsFor(
		() => props.id,
		(id: number) => fetch_tenants({ group: [id] }),
		form.setError,
	)
	createEffect(() => {
		setTenantValues((members() ?? []).map((row) => String(row.id)))
	})
	const tenantIds = (): number[] => tenantValues().map(Number)
	const prefix = form.editing ? 'tenant-group-edit' : 'tenant-group'
	const backTo = useFormReturnRoute('/tenant-groups', props.id)

	const body = (values: FormValues): TenantGroupCreate => ({
		name: values.name,
		description: text(description()),
		comments: text(comments()),
	})

	/** Saves, then refreshes the group members of the tenant selector. */
	async function saved<T>(res: Promise<Result<T, Error>>): Promise<Result<T, Error>> {
		const result = await res
		void refreshTenantContext()
		return result
	}

	/** Selected tenants that leave another group, as `Tenant (Group)`. */
	const movedTenants = (): string[] => {
		const selected = new Set(tenantIds())
		const groupNames = new Map((groups() ?? []).map((g) => [g.id, g.name]))
		return (allTenants() ?? []).flatMap((row) => {
			const group = row.tenant_group_id
			return selected.has(row.id) && group !== null && group !== props.id
				? [`${row.name} (${groupNames.get(group) ?? group})`]
				: []
		})
	}

	async function handleSubmit(e: SubmitEvent): Promise<void> {
		const moved = movedTenants()
		if (
			moved.length > 0 &&
			!window.confirm(t('tenantGroup.confirmMove', { tenants: moved.join(', ') }))
		) {
			e.preventDefault()
			return
		}
		await submit_entity_form(e, {
			form,
			name: name(),
			body,
			create: (input: TenantGroupCreate) =>
				saved(create_tenant_group({ ...input, tenant_ids: tenantIds() })),
			// Not before the members are known: the selection replaces them.
			update: (id: number, patch: Cleared<TenantGroupCreate>) =>
				saved(
					update_tenant_group(id, {
						...patch,
						tenant_ids: members.loading ? undefined : tenantIds(),
					}),
				),
			navigateTo: backTo(),
			reset: () => {
				setName('')
				setTenantValues([])
			},
		})
	}

	return (
		<FormPage
			form={form}
			title={form.editing ? t('tenantGroup.editTitle') : t('tenantGroup.addTitle')}
			name={form.record()?.name}
			loadingText={t('tenantGroup.loadingOne')}
			cancelTo={backTo()}
			onSubmit={handleSubmit}
		>
			<NameField
				id={`${prefix}-name`}
				placeholder={t('tenantGroup.namePlaceholder')}
				value={name()}
				onInput={setName}
				autofocus
			/>
			<DescriptionField
				id={`${prefix}-description`}
				value={description()}
				onInput={setDescription}
			/>
			<MultiSelectField
				id={`${prefix}-tenants`}
				label={tp('entity.tenant', 2)}
				values={tenantValues()}
				onChange={setTenantValues}
				options={tenantOptions()}
				disabled={allTenants.loading || members.loading}
			/>
			<CommentsField id={`${prefix}-comments`} value={comments()} onInput={setComments} />
		</FormPage>
	)
}

/** /tenant-groups/add — tenant group create form. */
export function TenantGroupAddPage(): JSX.Element {
	return <TenantGroupForm />
}

/** /tenant-groups/:id/edit — tenant group edit form. Saves back to the list when opened from it, else to the detail page. */
export function TenantGroupEditPage(props: { id: number }): JSX.Element {
	return <TenantGroupForm id={props.id} />
}
