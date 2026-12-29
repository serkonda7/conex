import { type IpRangeKind, normalizeMac, parseIp } from 'shared/src/schemas'
import { createSignal, type JSX } from 'solid-js'
import {
	type IpRangeJson,
	type IpReservationJson,
	save_range,
	save_reservation,
} from '../../api/subnets'
import { InlineError } from '../../components/feedback'
import { DescriptionField, Hint, SelectField, TextField } from '../../components/form'
import { confirmDiscard, Modal, ModalFormActions } from '../../components/modal'
import { t } from '../../i18n'
import { ipRangeKindOptions } from '../../i18n/labels'
import { text } from '../../lib/form'
import { useAction } from '../../lib/resource'

interface DialogProps<T> {
	subnet_id: number
	/** The edited row; omitted to add one. */
	row?: T
	on_close: () => void
}

/** Add / edit dialog of a DHCP, static or reserved range. */
export function RangeDialog(props: DialogProps<IpRangeJson>): JSX.Element {
	const [kind, setKind] = createSignal<IpRangeKind>(props.row?.kind ?? 'dhcp')
	const [start, setStart] = createSignal(props.row?.start_ip ?? '')
	const [end, setEnd] = createSignal(props.row?.end_ip ?? '')
	const [description, setDescription] = createSignal(props.row?.description ?? '')
	const [error, setError] = createSignal<string | null>(null)
	const save = useAction(setError)
	const dirty = (): boolean =>
		kind() !== (props.row?.kind ?? 'dhcp') ||
		start() !== (props.row?.start_ip ?? '') ||
		end() !== (props.row?.end_ip ?? '') ||
		description() !== (props.row?.description ?? '')
	const invalid = (): boolean => parseIp(start()) === null || parseIp(end()) === null

	async function handleSave(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		const input = {
			kind: kind(),
			start_ip: start(),
			end_ip: end(),
			description: text(description()),
		}
		if (
			!invalid() &&
			(await save.run(() => save_range(props.subnet_id, input, props.row?.id)))
		) {
			props.on_close()
		}
	}

	return (
		<Modal
			title={props.row ? t('subnet.editRange') : t('subnet.addRange')}
			dirty={dirty()}
			on_close={props.on_close}
		>
			<form class="form-stacked" onSubmit={handleSave}>
				<SelectField
					id="ip-range-kind"
					label={t('common.type')}
					value={kind()}
					onChange={(value: string) => setKind(value as IpRangeKind)}
					options={ipRangeKindOptions()}
					hint={kind() === 'static' ? <Hint>{t('subnet.staticHint')}</Hint> : undefined}
					required
				/>
				<TextField
					id="ip-range-start"
					label={t('subnet.rangeStart')}
					placeholder="10.0.0.100"
					value={start()}
					onInput={setStart}
					required
					autofocus
				/>
				<TextField
					id="ip-range-end"
					label={t('subnet.rangeEnd')}
					placeholder="10.0.0.199"
					value={end()}
					onInput={setEnd}
					required
				/>
				<DescriptionField
					id="ip-range-description"
					value={description()}
					onInput={setDescription}
				/>
				<ModalFormActions
					disabled={invalid() || save.pending()}
					on_close={() => confirmDiscard(dirty()) && props.on_close()}
				/>
			</form>
			<InlineError message={error()} alert />
		</Modal>
	)
}

/** Add / edit dialog of a reserved address; `address` pre-fills a new one. */
export function ReservationDialog(
	props: DialogProps<IpReservationJson> & { address?: string },
): JSX.Element {
	const initial = props.row?.address ?? props.address ?? ''
	const [address, setAddress] = createSignal(initial)
	const [name, setName] = createSignal(props.row?.name ?? '')
	const [mac, setMac] = createSignal(props.row?.mac ?? '')
	const [description, setDescription] = createSignal(props.row?.description ?? '')
	const [error, setError] = createSignal<string | null>(null)
	const save = useAction(setError)
	const dirty = (): boolean =>
		address() !== initial ||
		name() !== (props.row?.name ?? '') ||
		mac() !== (props.row?.mac ?? '') ||
		description() !== (props.row?.description ?? '')
	const macValue = (): string | null => (mac().trim() === '' ? null : normalizeMac(mac()))
	const invalid = (): boolean =>
		parseIp(address()) === null ||
		name().trim() === '' ||
		(mac().trim() !== '' && macValue() === null)

	async function handleSave(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		const input = {
			address: address(),
			name: name().trim(),
			mac: macValue(),
			description: text(description()),
		}
		if (
			!invalid() &&
			(await save.run(() => save_reservation(props.subnet_id, input, props.row?.id)))
		) {
			props.on_close()
		}
	}

	return (
		<Modal
			title={props.row ? t('subnet.editReservation') : t('subnet.addReservation')}
			dirty={dirty()}
			on_close={props.on_close}
		>
			<form class="form-stacked" onSubmit={handleSave}>
				<TextField
					id="ip-reservation-address"
					label={t('address.ipAddresses')}
					value={address()}
					onInput={setAddress}
					required
					autofocus={initial === ''}
				/>
				<TextField
					id="ip-reservation-name"
					label={t('subnet.hostName')}
					value={name()}
					onInput={setName}
					maxLength={255}
					required
					autofocus={initial !== ''}
				/>
				<TextField
					id="ip-reservation-mac"
					label={t('address.mac')}
					placeholder="aa:bb:cc:dd:ee:ff"
					value={mac()}
					onInput={setMac}
					hint={<Hint>{t('subnet.macHint')}</Hint>}
				/>
				<DescriptionField
					id="ip-reservation-description"
					value={description()}
					onInput={setDescription}
				/>
				<ModalFormActions
					disabled={invalid() || save.pending()}
					on_close={() => confirmDiscard(dirty()) && props.on_close()}
				/>
			</form>
			<InlineError message={error()} alert />
		</Modal>
	)
}
