/**
 * MAC address and IP configuration of a network port: shared by the device
 * port dialog and the VM network port dialog, plus the compact read-only
 * summary of the same data for tables.
 */
import { SegmentedControl } from '@serkonda7/solid-components'
import { type IpMode, MAX_IP_ADDRESSES, normalizeIpAddress, normalizeMac } from 'shared/src/schemas'
import { createSignal, For, type JSX, Show } from 'solid-js'
import { fetch_next_address, fetch_subnets, type SubnetListRow } from '../api/subnets'
import { t } from '../i18n'
import { ipModeLabel } from '../i18n/labels'
import { createRowsFor, useAction } from '../lib/resource'
import { InlineError } from './feedback'
import { Hint, SelectField, TextAreaField, TextField } from './form'

/** Network configuration of a port, as the API serves it. */
export interface PortAddresses {
	mac: string | null
	ip_mode: IpMode | null
	ip_addresses: string[]
}

/** Patch of the address fields; only changed fields are present. */
export interface AddressPatch {
	mac?: string | null
	ip_mode?: IpMode | null
	ip_addresses?: string[]
}

const MODES: readonly (IpMode | null)[] = [null, 'dhcp', 'static']

/** Addresses typed comma-, semicolon-, space- or newline-separated. */
export function splitAddresses(text: string): string[] {
	return text.split(/[\s,;]+/).filter((part) => part !== '')
}

/**
 * Editing state of the address fields, seeded from `initial` (empty for a
 * new port). `error` is the first validation problem, `patch` the changed
 * fields (mode and addresses travel together), `dirty` whether any changed.
 */
export function createAddressFields(initial?: PortAddresses): {
	mac: () => string
	setMac: (value: string) => void
	mode: () => IpMode | null
	setMode: (value: IpMode | null) => void
	addresses: () => string
	setAddresses: (value: string) => void
	error: () => string | null
	patch: () => AddressPatch
	/** Full values for a create body. */
	values: () => Required<AddressPatch>
	dirty: () => boolean
} {
	const [mac, setMac] = createSignal(initial?.mac ?? '')
	const [mode, setMode] = createSignal<IpMode | null>(initial?.ip_mode ?? null)
	const [addresses, setAddresses] = createSignal((initial?.ip_addresses ?? []).join(', '))

	const normalizedMac = (): string | null => normalizeMac(mac().trim())
	/** Valid, normalized, de-duplicated addresses; empty unless static. */
	const normalizedAddresses = (): string[] =>
		mode() === 'static'
			? [
					...new Set(
						splitAddresses(addresses()).flatMap(
							(part) => normalizeIpAddress(part) ?? [],
						),
					),
				]
			: []

	const error = (): string | null => {
		if (mac().trim() !== '' && normalizedMac() === null) {
			return t('address.invalidMac')
		}
		if (mode() !== 'static') {
			return null
		}
		const parts = splitAddresses(addresses())
		const bad = parts.find((part) => normalizeIpAddress(part) === null)
		if (bad !== undefined) {
			return t('address.invalidIp', { value: bad })
		}
		if (parts.length === 0) {
			return t('address.staticNeedsAddress')
		}
		return normalizedAddresses().length > MAX_IP_ADDRESSES
			? t('address.tooMany', { max: MAX_IP_ADDRESSES })
			: null
	}

	const currentMac = (): string | null => (mac().trim() === '' ? null : normalizedMac())
	const macChanged = (): boolean => currentMac() !== (initial?.mac ?? null)
	const ipChanged = (): boolean =>
		mode() !== (initial?.ip_mode ?? null) ||
		normalizedAddresses().join(' ') !== (initial?.ip_addresses ?? []).join(' ')

	return {
		mac,
		setMac,
		mode,
		setMode,
		addresses,
		setAddresses,
		error,
		patch: (): AddressPatch => ({
			...(macChanged() ? { mac: currentMac() } : {}),
			...(ipChanged() ? { ip_mode: mode(), ip_addresses: normalizedAddresses() } : {}),
		}),
		values: (): Required<AddressPatch> => ({
			mac: currentMac(),
			ip_mode: mode(),
			ip_addresses: normalizedAddresses(),
		}),
		dirty: (): boolean => macChanged() || ipChanged(),
	}
}

/** Picks a subnet and appends its next free address; nothing without a fitting subnet. */
function NextFreeField(props: {
	id: string
	fields: ReturnType<typeof createAddressFields>
	tenant_id: number | null
	site_id: number | null
}): JSX.Element {
	const [picked, setPicked] = createSignal('')
	const [error, setError] = createSignal<string | null>(null)
	const [subnets] = createRowsFor(
		() => props.tenant_id,
		(tenant: number) => fetch_subnets({ tenant, status: ['active'] }),
		setError,
	)
	/** Subnets open to the port's site; all of them when it has none. */
	const options = (): { value: string; label: string; detail: string }[] =>
		(subnets() ?? [])
			.filter(
				(row: SubnetListRow) =>
					row.site_id === null || props.site_id === null || row.site_id === props.site_id,
			)
			.map((row: SubnetListRow) => ({
				value: String(row.id),
				label: row.cidr,
				detail: row.name ?? '',
			}))
	const next = useAction(setError)

	async function pick(value: string): Promise<void> {
		if (value === '') {
			return
		}
		setPicked(value)
		await next.run(async () => {
			const typed = splitAddresses(props.fields.addresses())
			const res = await fetch_next_address(Number(value), typed)
			return res.map(({ address }) =>
				props.fields.setAddresses([...typed, address].join(', ')),
			)
		})
		setPicked('')
	}

	return (
		<Show when={options().length > 0}>
			<SelectField
				id={`${props.id}-next-free`}
				label={t('address.nextFree')}
				value={picked()}
				onChange={(value: string): void => void pick(value)}
				options={options()}
				emptyLabel={t('address.pickSubnet')}
				disabled={next.pending()}
			/>
			<InlineError message={error()} />
		</Show>
	)
}

/** MAC field, IP mode control and (for static) the address list field. */
export function AddressFields(props: {
	/** Id prefix of the inputs, e.g. `edit-port`. */
	id: string
	fields: ReturnType<typeof createAddressFields>
	/** Owner of the port, which limits the subnets offering a free address. */
	tenant_id: number | null
	/** null: unknown, offers the subnets of all sites. */
	site_id: number | null
}): JSX.Element {
	const fields = props.fields
	return (
		<>
			<TextField
				id={`${props.id}-mac`}
				label={t('address.mac')}
				value={fields.mac()}
				onInput={fields.setMac}
				placeholder="aa:bb:cc:dd:ee:ff"
				autocomplete="off"
			/>
			<div class="field">
				<span class="field-group-label" id={`${props.id}-ip-mode-label`}>
					{t('address.ip')}
				</span>
				<div class="field-control">
					<SegmentedControl
						name={`${props.id}-ip-mode`}
						labelledBy={`${props.id}-ip-mode-label`}
						options={MODES.map((mode) => ({
							value: mode ?? '',
							label: ipModeLabel(mode),
						}))}
						value={fields.mode() ?? ''}
						onChange={(value: string): void =>
							fields.setMode(value === '' ? null : (value as IpMode))
						}
					/>
				</div>
			</div>
			<Show when={fields.mode() === 'static'}>
				<TextAreaField
					id={`${props.id}-ip-addresses`}
					label={t('address.ipAddresses')}
					value={fields.addresses()}
					onInput={fields.setAddresses}
					rows={2}
					placeholder="10.0.0.5/24"
					hint={<Hint>{t('address.ipHint')}</Hint>}
				/>
				<NextFreeField
					id={props.id}
					fields={fields}
					tenant_id={props.tenant_id}
					site_id={props.site_id}
				/>
			</Show>
			<Show when={fields.error()}>
				{(message: () => string): JSX.Element => (
					<div class="field">
						<span />
						<div class="field-control">
							<div class="app-inline-error" role="alert">
								{message()}
							</div>
						</div>
					</div>
				)}
			</Show>
		</>
	)
}

/**
 * MAC and IP of a port for table cells: the MAC, then the addresses (or the
 * DHCP label). Shows nothing for a port without either.
 */
export function AddressSummary(props: PortAddresses): JSX.Element {
	return (
		<Show when={props.mac !== null || props.ip_mode !== null}>
			<div>
				<Show when={props.mac}>
					<div>{props.mac}</div>
				</Show>
				<Show when={props.ip_mode === 'dhcp'}>
					<div>{ipModeLabel('dhcp')}</div>
				</Show>
				<For each={props.ip_addresses}>
					{(address: string): JSX.Element => <div>{address}</div>}
				</For>
			</div>
		</Show>
	)
}
