import type { Result } from 'better-result'
import { createSignal, type JSX } from 'solid-js'
import { fetch_all_pages } from '../../api/client'
import { type ClusterRow, create_cluster, fetch_cluster, update_cluster } from '../../api/clusters'
import { fetch_device_roles } from '../../api/device_roles'
import { type DeviceListDevice, fetch_devices } from '../../api/devices'
import {
	CommentsField,
	DescriptionField,
	type FormOption,
	FormPage,
	Hint,
	MultiSelectField,
	NameField,
} from '../../components/form'
import { t } from '../../i18n'
import { type FormValues, submit_entity_form, text, useEntityForm } from '../../lib/form'
import { createRows, createRowsFor } from '../../lib/resource'
import { useFormReturnRoute } from '../../lib/router'
import { newObjectTenantId } from '../../lib/tenant_context'

/** The fields both forms send; a create adds the top-bar tenant. */
interface ClusterBody {
	name: string
	node_ids: number[]
	description?: string
	comments?: string
}

// Module-level loader: its identity keys the query cache.
const fetch_tenant_devices = (tenant: number): Promise<Result<DeviceListDevice[], Error>> =>
	fetch_all_pages((page) => fetch_devices({ tenant, ...page }))

/** Cluster create (`id` omitted) or edit form. The tenant is fixed after create. */
function ClusterForm(props: { id?: number }): JSX.Element {
	const [name, setName] = createSignal('')
	const [nodeValues, setNodeValues] = createSignal<string[]>([])
	const [description, setDescription] = createSignal('')
	const [comments, setComments] = createSignal('')
	const form = useEntityForm({
		id: props.id,
		load: fetch_cluster,
		fill: (row: ClusterRow) => {
			setName(row.name)
			setNodeValues(row.node_ids.map(String))
			setDescription(row.description ?? '')
			setComments(row.comments ?? '')
		},
	})
	const tenantId = (): number | null =>
		form.editing ? (form.record()?.tenant_id ?? null) : newObjectTenantId()
	const [devices] = createRowsFor(
		() => tenantId() ?? undefined,
		fetch_tenant_devices,
		form.setError,
	)
	const [roles] = createRows(fetch_device_roles, form.setError)
	/** The cluster's nodes and the tenant's devices that can join it. */
	const nodeOptions = (): FormOption[] => {
		const hostRoles = new Set(
			(roles() ?? []).filter((role) => role.can_host_vms === 1).map((role) => role.id),
		)
		return (devices() ?? [])
			.filter((device) =>
				device.cluster_id === null
					? hostRoles.has(device.device_role_id)
					: device.cluster_id === props.id,
			)
			.map((device) => ({
				value: device.id,
				label: device.name,
				detail: device.device_type_model,
			}))
	}
	const prefix = form.editing ? 'cluster-edit' : 'cluster'
	const backTo = useFormReturnRoute('/clusters', props.id)

	/** A new top-bar tenant makes the chosen nodes invalid: only listed ones are sent. */
	const nodeIds = (): number[] => {
		const listed = new Set(nodeOptions().map((option) => String(option.value)))
		return nodeValues()
			.filter((value) => form.editing || listed.has(value))
			.map(Number)
	}

	const body = (values: FormValues): ClusterBody => ({
		name: values.name,
		node_ids: nodeIds(),
		description: text(description()),
		comments: text(comments()),
	})

	async function handleSubmit(e: SubmitEvent): Promise<void> {
		await submit_entity_form(e, {
			form,
			name: name(),
			body,
			create: (input: ClusterBody) =>
				create_cluster({ ...input, tenant_id: newObjectTenantId() ?? undefined }),
			update: update_cluster,
			navigateTo: backTo(),
			reset: () => {
				setName('')
				setNodeValues([])
			},
		})
	}

	return (
		<FormPage
			form={form}
			title={form.editing ? t('cluster.editTitle') : t('cluster.addTitle')}
			name={form.record()?.name}
			loadingText={t('cluster.loadingOne')}
			cancelTo={backTo()}
			tenant="required"
			onSubmit={handleSubmit}
		>
			<NameField
				id={`${prefix}-name`}
				placeholder={t('cluster.namePlaceholder')}
				value={name()}
				onInput={setName}
				autofocus
			/>
			<MultiSelectField
				id={`${prefix}-nodes`}
				label={t('cluster.nodes')}
				values={nodeValues()}
				onChange={setNodeValues}
				options={nodeOptions()}
				hint={<Hint>{t('cluster.nodesHint')}</Hint>}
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

/** /clusters/add — cluster create form. */
export function ClusterAddPage(): JSX.Element {
	return <ClusterForm />
}

/** /clusters/:id/edit — cluster edit form. */
export function ClusterEditPage(props: { id: number }): JSX.Element {
	return <ClusterForm id={props.id} />
}
