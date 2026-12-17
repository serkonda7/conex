import { Result } from 'better-result'
import type { DeviceFace } from 'shared/src/types'
import { createSignal, type JSX } from 'solid-js'
import { fetch_rack, fetch_racks } from '../../api/racks'
import {
	create_shelf,
	delete_shelf,
	fetch_shelf,
	type ShelfRowJson,
	update_shelf,
} from '../../api/shelves'
import {
	CheckboxField,
	FormPage,
	Hint,
	row_options,
	SelectField,
	TextField,
} from '../../components/form'
import { t, tp } from '../../i18n'
import { faceOptions } from '../../i18n/labels'
import { submit_entity_form, useEntityForm } from '../../lib/form'
import { createRecord, createRowsFor } from '../../lib/resource'
import { type Crumb, navigate, parseId, queryFace, queryParam } from '../../lib/router'
import { type TenantContextFilters, tenantContextFilters } from '../../lib/tenant_context'
import { recordCrumb } from '../../lib/trails'

/** Whole number from a field, `fallback` when blank, NaN when malformed. */
function count(value: string, fallback: number): number {
	return value.trim() === '' ? fallback : Number(value)
}

/** Shelf create (`id` omitted) or edit form; saves back to its rack. */
function ShelfForm(props: { id?: number }): JSX.Element {
	// Rack-elevation deep link
	// (`/shelves/add?rack=<id>&position_u=<u>&face=front`) pre-fills the mount.
	const [rackId, setRackId] = createSignal(queryParam('rack'))
	const [face, setFace] = createSignal(queryFace() || 'front')
	const [positionU, setPositionU] = createSignal(queryParam('position_u'))
	const [name, setName] = createSignal('')
	const [mountHeight, setMountHeight] = createSignal('1')
	const [mountUsable, setMountUsable] = createSignal(false)
	const [reservedHeight, setReservedHeight] = createSignal('0')
	const [fullDepth, setFullDepth] = createSignal(true)
	const form = useEntityForm({
		id: props.id,
		load: fetch_shelf,
		fill: (row: ShelfRowJson) => {
			setRackId(String(row.rack_id))
			setName(row.name ?? '')
			setFace(row.face ?? 'front')
			setPositionU(String(row.position_u))
			setMountHeight(String(row.mount_height))
			setMountUsable(row.mount_usable)
			setReservedHeight(String(row.reserved_height))
			setFullDepth(row.is_full_depth)
		},
	})
	// Rack options: the racks of the tenant of the shelf's rack (or the deep
	// link's), else of the global tenant selection.
	const homeRackId = (): number | null =>
		parseId(String(form.record()?.rack_id ?? (form.editing ? '' : queryParam('rack'))))
	const [homeRack] = createRecord(homeRackId, fetch_rack, form.setError)
	const [racks] = createRowsFor(
		(): TenantContextFilters | null => {
			if (homeRackId() === null) {
				return form.editing ? null : tenantContextFilters()
			}
			const rack = homeRack()
			if (!rack) {
				return null
			}
			return rack.tenant_id === null ? {} : { tenant: rack.tenant_id }
		},
		fetch_racks,
		form.setError,
	)
	const prefix = form.editing ? 'shelf-edit' : 'shelf'

	const rackRoute = (): string => {
		const id = parseId(String(form.record()?.rack_id ?? rackId()))
		return id === null ? '/racks' : `/racks/${id}`
	}
	const rackCrumbs = (): Crumb[] => {
		const id = parseId(String(form.record()?.rack_id ?? rackId()))
		const rack = racks()?.find((r) => r.id === id)
		return [{ label: tp('entity.rack', 2), href: '/racks' }, ...recordCrumb(rack, '/racks')]
	}
	const shelfName = (): string | undefined => {
		const shelf = form.record()
		return shelf ? shelf.name || t('common.unitPosition', { u: shelf.position_u }) : undefined
	}

	function validate(): string | null {
		const position = Number(positionU())
		const mount = count(mountHeight(), 1)
		const reserved = count(reservedHeight(), 0)
		if (parseId(rackId()) === null) {
			return t('shelf.selectRackFirst')
		}
		if (!Number.isInteger(position) || position < 1) {
			return t('shelf.positionInvalid')
		}
		if (!Number.isInteger(mount) || mount < 0) {
			return t('shelf.mountHeightInvalid')
		}
		if (!Number.isInteger(reserved) || reserved < 0) {
			return t('shelf.reservedHeightInvalid')
		}
		if (mount + reserved < 1) {
			return t('shelf.heightRequired')
		}
		return null
	}

	async function handleSubmit(e: SubmitEvent): Promise<void> {
		await submit_entity_form(e, {
			form,
			name: name(),
			optionalName: true,
			validate,
			// No field is ever omitted, so the edit saves the same body.
			body: () => ({
				name: name().trim() || null,
				rack_id: Number(rackId()),
				face: face() as DeviceFace,
				position_u: Number(positionU()),
				mount_height: count(mountHeight(), 1),
				mount_usable: mountUsable(),
				reserved_height: count(reservedHeight(), 0),
				is_full_depth: fullDepth(),
			}),
			create: create_shelf,
			update: update_shelf,
			navigateTo: rackRoute(),
			reset: () => setPositionU(''),
		})
	}

	async function handleDelete(): Promise<void> {
		const shelf = form.record()
		const confirmText = t('list.confirmDelete', {
			noun: tp('noun.shelf', 1),
			name: shelf?.name ?? t('shelf.namePlaceholder'),
		})
		if (!shelf || !window.confirm(confirmText)) {
			return
		}
		form.setError(null)
		form.setSaving(true)
		const res = await delete_shelf(shelf.id)
		form.setSaving(false)
		if (Result.isError(res)) {
			form.setError(res.error.message)
			return
		}
		navigate(`/racks/${shelf.rack_id}`)
	}

	return (
		<FormPage
			form={form}
			title={form.editing ? t('shelf.editTitle') : t('shelf.addTitle')}
			name={shelfName()}
			crumbs={rackCrumbs()}
			loadingText={t('shelf.loadingOne')}
			cancelTo={rackRoute()}
			onSubmit={handleSubmit}
			onDelete={() => void handleDelete()}
		>
			<SelectField
				id={`${prefix}-rack`}
				label={tp('entity.rack', 1)}
				required
				value={rackId()}
				onChange={setRackId}
				options={row_options(racks() ?? [])}
				emptyLabel={t('shelf.rackPlaceholder')}
			/>
			<SelectField
				id={`${prefix}-face`}
				label={t('shelf.face')}
				required
				value={face()}
				disabled={rackId() === ''}
				onChange={setFace}
				options={faceOptions()}
			/>
			<TextField
				id={`${prefix}-name`}
				label={t('shelf.nameOptional')}
				placeholder={t('shelf.namePlaceholder')}
				value={name()}
				onInput={setName}
				autofocus
			/>
			<TextField
				id={`${prefix}-position`}
				label={t('shelf.position')}
				placeholder={form.editing ? undefined : '10'}
				type="number"
				min={1}
				max={100}
				required
				value={positionU()}
				onInput={setPositionU}
				hint={<Hint>{t('shelf.positionHint')}</Hint>}
			/>
			<TextField
				id={`${prefix}-mount-height`}
				label={t('shelf.mountHeight')}
				type="number"
				min={0}
				value={mountHeight()}
				onInput={setMountHeight}
				hint={<Hint>{t('shelf.mountHeightHint')}</Hint>}
			/>
			<CheckboxField
				id={`${prefix}-mount-usable`}
				label={t('shelf.mountUsable')}
				checked={mountUsable()}
				onChange={setMountUsable}
			/>
			<TextField
				id={`${prefix}-reserved-height`}
				label={t('shelf.reservedHeight')}
				type="number"
				min={0}
				value={reservedHeight()}
				onInput={setReservedHeight}
				hint={<Hint>{t('shelf.reservedHeightHint')}</Hint>}
			/>
			<CheckboxField
				id={`${prefix}-full-depth`}
				label={t('common.fullDepth')}
				checked={fullDepth()}
				onChange={setFullDepth}
			/>
		</FormPage>
	)
}

/** /shelves/add — shelf create form (rack fixture, separate from devices). */
export function ShelfAddPage(): JSX.Element {
	return <ShelfForm />
}

/** /shelves/:id/edit — shelf edit form. Saves back to its rack. */
export function ShelfEditPage(props: { id: number }): JSX.Element {
	return <ShelfForm id={props.id} />
}
