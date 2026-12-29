import type { ComboboxOption } from '@serkonda7/solid-components'
import {
	MAX_DESK_GROUP_ARM,
	MAX_PILLAR_SIDE,
	MIN_DESK_DEPTH,
	MIN_DESK_GROUP_ARM,
	MIN_PILLAR_SIDE,
	type PillarShape,
} from 'shared/src/schemas'
import { createUniqueId, For, type JSX, Show } from 'solid-js'
import type { FloorplanLinkLocationJson } from '../../api/floorplan_drawings'
import { fetch_location_employees } from '../../api/tenancy'
import { t } from '../../i18n'
import { pillarShapeOptions } from '../../i18n/labels'
import { createRowsFor } from '../../lib/resource'
import { locationOptions } from '../../pages/locations/options'
import { Combobox } from '../combobox'
import {
	CURVE_SHARE,
	MAX_GROUP_DEPTH,
	maxCurve,
	type NewDeskGroup,
	type NewPillar,
	normalDegrees,
	round2,
} from './model'

/** A number field of the selection card or the dock that commits on change. */
export function NumberField(props: {
	label: string
	value: number
	min: number
	max: number
	step?: number
	on_commit: (value: number) => void
}): JSX.Element {
	return (
		<label>
			<span>{props.label}</span>
			<input
				type="number"
				class="drawn-plan-control"
				value={String(round2(props.value))}
				min={props.min}
				max={props.max}
				step={props.step ?? 1}
				onChange={(e: Event & { currentTarget: HTMLInputElement }) => {
					const value = Number(e.currentTarget.value)
					if (Number.isFinite(value) && value >= props.min && value <= props.max) {
						props.on_commit(value)
					} else {
						e.currentTarget.value = String(round2(props.value))
					}
				}}
			/>
		</label>
	)
}

/** Straight or curved front of a desk group's desks. */
export function GroupFrontField(props: {
	group: NewDeskGroup
	on_commit: (patch: Partial<NewDeskGroup>) => void
}): JSX.Element {
	return (
		<label>
			<span>{t('drawnPlan.groupFront')}</span>
			<select
				class="drawn-plan-control"
				value={props.group.curve > 0 ? 'curved' : 'straight'}
				onChange={(e: Event & { currentTarget: HTMLSelectElement }) =>
					props.on_commit({
						curve:
							e.currentTarget.value === 'curved'
								? round2(CURVE_SHARE * maxCurve(props.group))
								: 0,
					})
				}
			>
				<option value="straight">{t('drawnPlan.frontStraight')}</option>
				<option value="curved">{t('drawnPlan.frontCurved')}</option>
			</select>
		</label>
	)
}

/** Divider length, depth and front of a desk group; a changed length or depth moves the other into range. */
export function DeskGroupFields(props: {
	group: NewDeskGroup
	on_commit: (patch: Partial<NewDeskGroup>) => void
}): JSX.Element {
	return (
		<>
			<NumberField
				label={t('drawnPlan.dividerLength')}
				value={props.group.arm}
				min={MIN_DESK_GROUP_ARM}
				max={MAX_DESK_GROUP_ARM}
				on_commit={(arm: number) => props.on_commit({ arm })}
			/>
			<NumberField
				label={t('drawnPlan.groupDepth')}
				value={props.group.depth}
				min={MIN_DESK_DEPTH}
				max={MAX_GROUP_DEPTH}
				on_commit={(depth: number) => props.on_commit({ depth })}
			/>
			<GroupFrontField group={props.group} on_commit={props.on_commit} />
		</>
	)
}

/** Shape, size and rotation of a pillar; a round one has one diameter. */
export function PillarFields(props: {
	pillar: NewPillar
	on_commit: (patch: Partial<NewPillar>) => void
}): JSX.Element {
	return (
		<>
			<label>
				<span>{t('drawnPlan.pillarShape')}</span>
				<select
					class="drawn-plan-control"
					value={props.pillar.shape}
					onChange={(e: Event & { currentTarget: HTMLSelectElement }) => {
						const shape = pillarShapeOptions().find(
							(option) => option.value === e.currentTarget.value,
						)?.value
						if (shape) {
							props.on_commit({ shape })
						}
					}}
				>
					<For each={pillarShapeOptions()}>
						{(option: { value: PillarShape; label: string }) => (
							<option value={option.value}>{option.label}</option>
						)}
					</For>
				</select>
			</label>
			<NumberField
				label={t(props.pillar.shape === 'round' ? 'drawnPlan.diameter' : 'drawnPlan.width')}
				value={props.pillar.width}
				min={MIN_PILLAR_SIDE}
				max={MAX_PILLAR_SIDE}
				on_commit={(width: number) => props.on_commit({ width })}
			/>
			<Show when={props.pillar.shape === 'rect'}>
				<NumberField
					label={t('drawnPlan.depth')}
					value={props.pillar.depth}
					min={MIN_PILLAR_SIDE}
					max={MAX_PILLAR_SIDE}
					on_commit={(depth: number) => props.on_commit({ depth })}
				/>
				<NumberField
					label={t('drawnPlan.rotation')}
					value={props.pillar.rotation}
					min={0}
					max={360}
					on_commit={(rotation: number) =>
						props.on_commit({ rotation: normalDegrees(rotation) })
					}
				/>
			</Show>
		</>
	)
}

/**
 * Options of a linked-location picker: `locations` in tree order, named with
 * their ancestors as detail (`locationOptions`), those `keep` leaves out
 * dropped. A linked `value` missing from `locations` (hidden or deleted)
 * comes first under its known name.
 */
export function linkOptions(
	locations: FloorplanLinkLocationJson[],
	value: number | undefined,
	known: Map<number, string>,
	keep: (location: FloorplanLinkLocationJson) => boolean = (): boolean => true,
): ComboboxOption[] {
	const kept = new Set(locations.filter(keep).map((location) => location.id))
	const options = locationOptions(locations)
		.filter((option) => kept.has(Number(option.value)))
		.map((option) => ({ ...option, value: String(option.value) }))
	return value === undefined || options.some((option) => option.value === String(value))
		? options
		: [
				{
					value: String(value),
					label: known.get(value) ?? t('drawnPlan.unknownLocation', { id: value }),
				},
				...options,
			]
}

/** Whether a desk or desk group may link to `location`. */
export function isDeskLocation(location: FloorplanLinkLocationJson): boolean {
	return location.type === 'desk'
}

/** The location a desk or cable tray links to, picked from the owner's locations (all types unless `keep` narrows them). */
export function LocationField(props: {
	/** Field label; "Location" without one. */
	label?: string
	value: number | undefined
	locations: FloorplanLinkLocationJson[]
	/** Names of linked locations missing from `locations` (hidden or deleted). */
	known: Map<number, string>
	on_commit: (value: number | undefined) => void
	/** Creates a location named after the search text and links it. */
	on_add: (name: string) => void
	/** Text of the pinned create entry. */
	add_label: string
	/** Which locations to offer; all without one. */
	keep?: (location: FloorplanLinkLocationJson) => boolean
}): JSX.Element {
	const id = createUniqueId()
	return (
		<div class="floorplan-inspector-field">
			<label for={id}>{props.label ?? t('drawnPlan.location')}</label>
			<Combobox
				id={id}
				value={props.value === undefined ? '' : String(props.value)}
				onChange={(raw: string) => props.on_commit(raw === '' ? undefined : Number(raw))}
				options={linkOptions(props.locations, props.value, props.known, props.keep)}
				emptyLabel={t('drawnPlan.noLocation')}
				onAdd={props.on_add}
				addLabel={props.add_label}
			/>
		</div>
	)
}

/**
 * The room location a drawn room links to: the owner's rooms and building sections no other room of
 * the plan links to, searchable, each with its ancestors beside it.
 */
export function RoomLocationField(props: {
	value: number | undefined
	locations: FloorplanLinkLocationJson[]
	/** Names of linked locations missing from `locations` (hidden or deleted). */
	known: Map<number, string>
	/** Locations other rooms of the plan link to. */
	taken: ReadonlySet<number>
	on_commit: (value: number | undefined) => void
	/** Creates a room named after the search text and links it. */
	on_add: (name: string) => void
}): JSX.Element {
	const options = (): ComboboxOption[] =>
		linkOptions(
			props.locations,
			props.value,
			props.known,
			(location: FloorplanLinkLocationJson) =>
				(location.type === 'room' || location.type === 'building') &&
				(location.id === props.value || !props.taken.has(location.id)),
		)
	return (
		<div class="floorplan-inspector-field">
			<Combobox
				ariaLabel={t('locationType.room')}
				autofocus
				value={props.value === undefined ? '' : String(props.value)}
				onChange={(raw: string) => props.on_commit(raw === '' ? undefined : Number(raw))}
				options={options()}
				emptyLabel={t('drawnPlan.noRoom')}
				onAdd={props.on_add}
				addLabel={t('drawnPlan.createRoom')}
			/>
		</div>
	)
}

/** The employees sitting at the linked desk location, read-only (they are assigned on the employee). */
export function DeskEmployees(props: { location: number | undefined }): JSX.Element {
	const [employees] = createRowsFor(() => props.location, fetch_location_employees)
	return (
		<Show when={(employees() ?? []).length > 0}>
			<p class="field-hint">
				{t('location.employees')}:{' '}
				<For each={employees()}>
					{(employee: { id: number; name: string }, index: () => number) => (
						<>
							{index() > 0 ? ', ' : ''}
							<a href={`/employees/${employee.id}`}>{employee.name}</a>
						</>
					)}
				</For>
			</p>
		</Show>
	)
}
