import { IconPencil, IconTrash } from '@tabler/icons-solidjs'
import { createSignal, type JSX, Show } from 'solid-js'
import {
	create_vm_interface,
	delete_vm_interface,
	fetch_vm_interfaces,
	update_vm_interface,
	type VmInterfaceJson,
} from '../../api/virtual_machines'
import { AddressFields, AddressSummary, createAddressFields } from '../../components/address_fields'
import { DataTable } from '../../components/data_table'
import { Empty, InlineError } from '../../components/feedback'
import { TextField } from '../../components/form'
import { confirmDiscard, Modal } from '../../components/modal'
import { t, tp } from '../../i18n'
import { createRowsFor, useAction } from '../../lib/resource'

/** `null`: closed, `'new'`: adding, a port: editing it. */
type Editing = VmInterfaceJson | 'new' | null

/** Add / edit dialog of one virtual network port: name, MAC and IP. */
function VmPortDialog(props: {
	vm_id: number
	port: VmInterfaceJson | null
	tenant_id: number | null
	site_id: number | null
	on_saved: () => void
	on_close: () => void
}): JSX.Element {
	const [name, setName] = createSignal(props.port?.name ?? '')
	const [error, setError] = createSignal<string | null>(null)
	const addresses = createAddressFields(props.port ?? undefined)
	const save = useAction(setError)
	const dirty = (): boolean => name().trim() !== (props.port?.name ?? '') || addresses.dirty()
	const invalid = (): boolean => !name().trim() || !!addresses.error()

	async function handleSave(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		if (invalid()) {
			return
		}
		const port = props.port
		const trimmed = name().trim()
		const ok = port
			? await save.run(() =>
					update_vm_interface(props.vm_id, port.id, {
						...(trimmed !== port.name ? { name: trimmed } : {}),
						...addresses.patch(),
					}),
				)
			: await save.run(() =>
					create_vm_interface(props.vm_id, { name: trimmed, ...addresses.values() }),
				)
		if (ok) {
			props.on_saved()
		}
	}

	return (
		<Modal
			title={
				props.port
					? t('vm.editNetworkPort', { name: props.port.name })
					: t('vm.addNetworkPort')
			}
			dirty={dirty()}
			on_close={props.on_close}
		>
			<form class="form-stacked" onSubmit={handleSave}>
				<TextField
					id="vm-port-name"
					label={t('common.name')}
					value={name()}
					onInput={setName}
					placeholder={t('vm.networkPortNamePlaceholder')}
					required
					autofocus
				/>
				<AddressFields
					id="vm-port"
					fields={addresses}
					tenant_id={props.tenant_id}
					site_id={props.site_id}
				/>
				<div class="form-actions modal-actions">
					<button type="submit" disabled={invalid() || save.pending()}>
						{t('common.save')}
					</button>
					<button
						type="button"
						onClick={() => confirmDiscard(dirty()) && props.on_close()}
					>
						{t('common.cancel')}
					</button>
				</div>
			</form>
			<InlineError message={error()} alert />
		</Modal>
	)
}

/**
 * Network ports section of the VM detail page: name, MAC and IP of each
 * virtual port. `editable` adds the add, edit and delete controls.
 */
export function VmNetworkPorts(props: {
	vm_id: number
	tenant_id: number | null
	/** Site of the host device; null when unknown. */
	site_id: number | null
	editable: boolean
}): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [editing, setEditing] = createSignal<Editing>(null)
	const [ports, { refetch }] = createRowsFor(() => props.vm_id, fetch_vm_interfaces, setError)
	const remove = useAction(setError)

	async function handleDelete(port: VmInterfaceJson): Promise<void> {
		const name = tp('noun.vmInterface', 1)
		if (!window.confirm(t('list.confirmDelete', { noun: name, name: port.name }))) {
			return
		}
		if (await remove.run(() => delete_vm_interface(props.vm_id, port.id))) {
			await refetch()
		}
	}

	return (
		<section class="component-section flat-table" id="vm-network-ports">
			<div class="card-header">
				<h3>
					{t('vm.networkPorts')} <span class="badge">{(ports() ?? []).length}</span>
				</h3>
				<Show when={props.editable}>
					<button
						type="button"
						onClick={() => {
							setError(null)
							setEditing('new')
						}}
					>
						{t('vm.addNetworkPort')}
					</button>
				</Show>
			</div>
			<DataTable
				class="component-table"
				columnLines
				rows={() => ports() ?? []}
				getRowId={(row: VmInterfaceJson): number => row.id}
				loading={() => ports.loading}
				emptyContent={<Empty message={t('vm.noNetworkPorts')} />}
				columns={[
					{
						key: 'name',
						label: t('common.name'),
						getValue: (row: VmInterfaceJson): string => row.name,
					},
					{
						key: 'address',
						label: t('device.macIp'),
						getValue: (row: VmInterfaceJson): JSX.Element => (
							<AddressSummary
								mac={row.mac}
								ip_mode={row.ip_mode}
								ip_addresses={row.ip_addresses}
							/>
						),
					},
				]}
				rowActions={
					props.editable
						? (row: VmInterfaceJson): JSX.Element => (
								<>
									<button
										type="button"
										class="icon-btn"
										title={t('vm.editNetworkPort', { name: row.name })}
										aria-label={t('vm.editNetworkPort', { name: row.name })}
										onClick={(): void => {
											setError(null)
											setEditing(row)
										}}
									>
										<IconPencil size={20} />
									</button>
									<button
										type="button"
										class="icon-btn icon-btn-danger"
										disabled={remove.pending()}
										title={t('vm.deleteNetworkPort', { name: row.name })}
										aria-label={t('vm.deleteNetworkPort', { name: row.name })}
										onClick={(): void => void handleDelete(row)}
									>
										<IconTrash size={20} />
									</button>
								</>
							)
						: undefined
				}
			/>
			<InlineError message={error()} />
			<Show when={editing()} keyed>
				{(current: VmInterfaceJson | 'new'): JSX.Element => (
					<VmPortDialog
						vm_id={props.vm_id}
						port={current === 'new' ? null : current}
						tenant_id={props.tenant_id}
						site_id={props.site_id}
						on_saved={() => {
							setEditing(null)
							void refetch()
						}}
						on_close={() => setEditing(null)}
					/>
				)}
			</Show>
		</section>
	)
}
