import type { WirelessBand, WirelessSecurity } from 'shared/src/schemas'
import { createSignal, type JSX } from 'solid-js'
import { fetch_sites } from '../../api/tenancy'
import {
	create_wireless_network,
	fetch_wireless_network,
	update_wireless_network,
	type WirelessNetworkRow,
} from '../../api/wireless_networks'
import {
	CheckboxField,
	CommentsField,
	DescriptionField,
	FormPage,
	MultiSelectField,
	row_options,
	SelectField,
	TextField,
} from '../../components/form'
import { t, tp } from '../../i18n'
import { wirelessBandOptions, wirelessSecurityOptions } from '../../i18n/labels'
import { type FormValues, id_value, submit_entity_form, text, useEntityForm } from '../../lib/form'
import { createRowsFor } from '../../lib/resource'
import { parseId, queryParam, useFormReturnRoute } from '../../lib/router'
import { newObjectTenantId } from '../../lib/tenant_context'

/** The fields both forms send; a create adds the top-bar tenant. */
interface WirelessNetworkBody {
	name: string
	site_id: number | null
	security: WirelessSecurity
	bands: WirelessBand[]
	vlan: number | null
	hidden: boolean
	guest: boolean
	description?: string
	comments?: string
}

/** Wireless network create (`id` omitted) or edit form. The tenant is fixed after create. */
function WirelessNetworkForm(props: { id?: number }): JSX.Element {
	const [name, setName] = createSignal(queryParam('name'))
	const [siteId, setSiteId] = createSignal(queryParam('site'))
	const [security, setSecurity] = createSignal<WirelessSecurity>('wpa2-personal')
	const [bands, setBands] = createSignal<WirelessBand[]>([])
	const [vlan, setVlan] = createSignal('')
	const [hidden, setHidden] = createSignal(false)
	const [guest, setGuest] = createSignal(false)
	const [description, setDescription] = createSignal('')
	const [comments, setComments] = createSignal('')
	const form = useEntityForm({
		id: props.id,
		load: fetch_wireless_network,
		fill: (row: WirelessNetworkRow) => {
			setName(row.name)
			setSiteId(id_value(row.site_id))
			setSecurity(row.security)
			setBands(row.bands)
			setVlan(row.vlan === null ? '' : String(row.vlan))
			setHidden(row.hidden)
			setGuest(row.guest)
			setDescription(row.description ?? '')
			setComments(row.comments ?? '')
		},
	})
	// Sites of the network's tenant: the record's, else the top-bar tenant's.
	const tenantId = (): number | null =>
		form.editing ? (form.record()?.tenant_id ?? null) : newObjectTenantId()
	const [sites] = createRowsFor(
		() => tenantId() ?? undefined,
		(tenant: number) => fetch_sites({ tenant }),
		form.setError,
	)
	const prefix = form.editing ? 'wireless-edit' : 'wireless'
	const backTo = useFormReturnRoute('/wireless-networks', props.id)

	function validate(): string | null {
		const value = vlan().trim()
		const n = Number(value)
		return value !== '' && !(Number.isInteger(n) && n >= 1 && n <= 4094)
			? t('wireless.vlanInvalid')
			: null
	}

	const body = (values: FormValues): WirelessNetworkBody => ({
		name: values.name,
		site_id: parseId(siteId()),
		security: security(),
		bands: bands(),
		vlan: vlan().trim() === '' ? null : Number(vlan()),
		hidden: hidden(),
		guest: guest(),
		description: text(description()),
		comments: text(comments()),
	})

	async function handleSubmit(e: SubmitEvent): Promise<void> {
		await submit_entity_form(e, {
			form,
			name: name(),
			validate,
			body,
			create: (input: WirelessNetworkBody) =>
				create_wireless_network({ ...input, tenant_id: newObjectTenantId() ?? undefined }),
			update: update_wireless_network,
			navigateTo: backTo(),
			reset: () => setName(''),
		})
	}

	return (
		<FormPage
			form={form}
			title={form.editing ? t('wireless.editTitle') : t('wireless.addTitle')}
			name={form.record()?.name}
			loadingText={t('wireless.loadingOne')}
			cancelTo={backTo()}
			tenant="required"
			onSubmit={handleSubmit}
		>
			<TextField
				id={`${prefix}-name`}
				label={t('wireless.ssid')}
				placeholder={t('wireless.ssidPlaceholder')}
				value={name()}
				onInput={setName}
				maxLength={32}
				required
				autofocus
			/>
			<SelectField
				id={`${prefix}-site`}
				label={tp('entity.site', 1)}
				value={siteId()}
				onChange={setSiteId}
				options={row_options(sites() ?? [])}
				emptyLabel={t('wireless.allSites')}
			/>
			<SelectField
				id={`${prefix}-security`}
				label={t('wireless.security')}
				value={security()}
				onChange={(value: string) => setSecurity(value as WirelessSecurity)}
				options={wirelessSecurityOptions()}
				required
			/>
			<MultiSelectField
				id={`${prefix}-bands`}
				label={t('wireless.bands')}
				values={bands()}
				onChange={(values: string[]) => setBands(values as WirelessBand[])}
				options={wirelessBandOptions()}
			/>
			<TextField
				id={`${prefix}-vlan`}
				label={t('wireless.vlan')}
				value={vlan()}
				onInput={setVlan}
				type="number"
				min={1}
				max={4094}
				inputmode="numeric"
			/>
			<CheckboxField
				id={`${prefix}-guest`}
				label={t('wireless.guest')}
				checked={guest()}
				onChange={setGuest}
			/>
			<CheckboxField
				id={`${prefix}-hidden`}
				label={t('wireless.hidden')}
				checked={hidden()}
				onChange={setHidden}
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

/** /wireless-networks/add — wireless network create form. */
export function WirelessNetworkAddPage(): JSX.Element {
	return <WirelessNetworkForm />
}

/** /wireless-networks/:id/edit — wireless network edit form. */
export function WirelessNetworkEditPage(props: { id: number }): JSX.Element {
	return <WirelessNetworkForm id={props.id} />
}
