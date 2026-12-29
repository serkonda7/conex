import { normalizeCidr, parseIp, type SubnetStatus } from 'shared/src/schemas'
import { createEffect, createMemo, createSignal, type JSX } from 'solid-js'
import { create_subnet, fetch_subnet, type SubnetRow, update_subnet } from '../../api/subnets'
import { fetch_sites } from '../../api/tenancy'
import { fetch_vlans, type VlanListRow } from '../../api/vlans'
import { splitAddresses } from '../../components/address_fields'
import {
	CommentsField,
	DescriptionField,
	FormPage,
	Hint,
	row_options,
	SelectField,
	TextField,
} from '../../components/form'
import { t, tp } from '../../i18n'
import { subnetStatusOptions } from '../../i18n/labels'
import { type FormValues, id_value, submit_entity_form, text, useEntityForm } from '../../lib/form'
import { createRowsFor } from '../../lib/resource'
import { parseId, queryParam, useFormReturnRoute } from '../../lib/router'
import { newObjectTenantId } from '../../lib/tenant_context'
import { vlanOptions } from './options'

/** The fields both forms send; a create adds the top-bar tenant. */
interface SubnetBody {
	cidr: string
	name: string
	site_id: number | null
	vlan_id: number | null
	status: SubnetStatus
	gateway: string | null
	dns_servers: string[]
	description?: string
	comments?: string
}

/**
 * Subnet create (`id` omitted) or edit form. The tenant is fixed after
 * create. `?cidr=`, `?site=` and `?vlan=` pre-fill a new subnet.
 */
function SubnetForm(props: { id?: number }): JSX.Element {
	const [cidr, setCidr] = createSignal(queryParam('cidr'))
	const [name, setName] = createSignal(queryParam('name'))
	const [siteId, setSiteId] = createSignal(queryParam('site'))
	const [vlanId, setVlanId] = createSignal(queryParam('vlan'))
	const [status, setStatus] = createSignal<SubnetStatus>('active')
	const [gateway, setGateway] = createSignal('')
	const [dns, setDns] = createSignal('')
	const [description, setDescription] = createSignal('')
	const [comments, setComments] = createSignal('')
	const form = useEntityForm({
		id: props.id,
		load: fetch_subnet,
		fill: (row: SubnetRow) => {
			setCidr(row.cidr)
			setName(row.name ?? '')
			setSiteId(id_value(row.site_id))
			setVlanId(id_value(row.vlan_id))
			setStatus(row.status)
			setGateway(row.gateway ?? '')
			setDns(row.dns_servers.join(', '))
			setDescription(row.description ?? '')
			setComments(row.comments ?? '')
		},
	})
	const tenantId = (): number | undefined =>
		(form.editing ? form.record()?.tenant_id : newObjectTenantId()) ?? undefined
	const [sites] = createRowsFor(
		tenantId,
		(tenant: number) => fetch_sites({ tenant }),
		form.setError,
	)
	const [vlans, { refetch: refetchVlans }] = createRowsFor(
		tenantId,
		(tenant: number) => fetch_vlans({ tenant }),
		form.setError,
	)
	/** VLANs of the subnet's site and those of all sites. */
	const siteVlans = createMemo((): VlanListRow[] | undefined =>
		vlans()?.filter((row) => row.site_id === null || row.site_id === parseId(siteId())),
	)
	createEffect(() => {
		const rows = siteVlans()
		if (rows && vlanId() !== '' && !rows.some((row) => String(row.id) === vlanId())) {
			setVlanId('')
		}
	})
	const prefix = form.editing ? 'subnet-edit' : 'subnet'
	const backTo = useFormReturnRoute('/subnets', props.id)

	function validate(): string | null {
		if (normalizeCidr(cidr()) === null) {
			return t('subnet.invalidCidr')
		}
		const bad = [gateway().trim(), ...splitAddresses(dns())].find(
			(value) => value !== '' && parseIp(value) === null,
		)
		return bad === undefined ? null : t('address.invalidIp', { value: bad })
	}

	async function handleSubmit(e: SubmitEvent): Promise<void> {
		await submit_entity_form(e, {
			form,
			name: name(),
			optionalName: true,
			validate,
			body: (values: FormValues): SubnetBody => ({
				cidr: cidr().trim(),
				name: values.name,
				site_id: parseId(siteId()),
				vlan_id: parseId(vlanId()),
				status: status(),
				gateway: gateway().trim() || null,
				dns_servers: splitAddresses(dns()),
				description: text(description()),
				comments: text(comments()),
			}),
			create: (input: SubnetBody) =>
				create_subnet({ ...input, tenant_id: newObjectTenantId() ?? undefined }),
			update: update_subnet,
			navigateTo: backTo(),
			reset: () => {
				setCidr('')
				setName('')
				setGateway('')
			},
		})
	}

	return (
		<FormPage
			form={form}
			title={form.editing ? t('subnet.editTitle') : t('subnet.addTitle')}
			name={form.record()?.cidr}
			loadingText={t('subnet.loadingOne')}
			cancelTo={backTo()}
			tenant="required"
			onSubmit={handleSubmit}
		>
			<TextField
				id={`${prefix}-cidr`}
				label={tp('entity.subnet', 1)}
				placeholder="10.0.0.0/24"
				value={cidr()}
				onInput={setCidr}
				required
				autofocus
			/>
			<TextField
				id={`${prefix}-name`}
				label={t('common.name')}
				placeholder={t('vlan.namePlaceholder')}
				value={name()}
				onInput={setName}
				maxLength={100}
			/>
			<SelectField
				id={`${prefix}-status`}
				label={t('common.status')}
				value={status()}
				onChange={(value: string) => setStatus(value as SubnetStatus)}
				options={subnetStatusOptions()}
				hint={
					status() === 'container' ? <Hint>{t('subnet.containerHint')}</Hint> : undefined
				}
				required
			/>
			<SelectField
				id={`${prefix}-site`}
				label={tp('entity.site', 1)}
				value={siteId()}
				onChange={setSiteId}
				options={row_options(sites() ?? [])}
				emptyLabel={t('subnet.allSites')}
			/>
			<SelectField
				id={`${prefix}-vlan`}
				label={tp('entity.vlan', 1)}
				value={vlanId()}
				onChange={setVlanId}
				options={vlanOptions(siteVlans())}
				emptyLabel={t('subnet.noVlan')}
				reload={refetchVlans}
				add={{ label: tp('entity.vlan', 1), href: '/vlans/add' }}
			/>
			<TextField
				id={`${prefix}-gateway`}
				label={t('subnet.gateway')}
				placeholder="10.0.0.1"
				value={gateway()}
				onInput={setGateway}
			/>
			<TextField
				id={`${prefix}-dns`}
				label={t('subnet.dns')}
				placeholder="10.0.0.10, 10.0.0.11"
				value={dns()}
				onInput={setDns}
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

/** /subnets/add — subnet create form. */
export function SubnetAddPage(): JSX.Element {
	return <SubnetForm />
}

/** /subnets/:id/edit — subnet edit form. */
export function SubnetEditPage(props: { id: number }): JSX.Element {
	return <SubnetForm id={props.id} />
}
