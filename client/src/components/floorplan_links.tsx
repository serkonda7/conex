/**
 * Detail-grid rows linking to floor plans: the plans that reference an
 * object ("On floor plan of X" for a rack or device, "Linked from Y" for a
 * location) and the placed outlets a device is cabled to. They render
 * nothing while loading, or when there are none and no `fallback` is given;
 * a failed lookup reports to `onError`.
 */
import { For, type JSX, Show } from 'solid-js'
import {
	type FloorplanLinkJson,
	type FloorplanLinkTarget,
	type FloorplanOutletJson,
	fetch_floorplan_links,
} from '../api/floorplan_drawings'
import { type MessageKey, t } from '../i18n'
import { floorplanHref } from '../lib/floorplan_link'
import { createRowsFor, type ErrorSink } from '../lib/resource'

export function FloorplanLinks(props: {
	target: FloorplanLinkTarget
	label: MessageKey
	/** Shown instead of the links when there are none; without it the row is left out. */
	fallback?: JSX.Element
	onError?: ErrorSink
}): JSX.Element {
	const [links] = createRowsFor(() => props.target, fetch_floorplan_links, props.onError)
	const empty = (): boolean => (links() ?? []).length === 0
	return (
		<Show when={!links.loading && (!empty() || props.fallback !== undefined)}>
			<dt>{t(props.label)}</dt>
			<dd>
				<Show when={empty()}>{props.fallback}</Show>
				<For each={links()}>
					{(link: FloorplanLinkJson, index: () => number) => (
						<>
							<Show when={index() > 0}>{', '}</Show>
							<a href={floorplanHref(link.drawing_id, props.target)}>
								{link.owner_name}
							</a>
						</>
					)}
				</For>
			</dd>
		</Show>
	)
}

/**
 * Detail-grid row of the outlets a device's ports are cabled to and where
 * they sit: "eth0 → PP-A 12 (floor plan of X)". Renders nothing without
 * placed outlets.
 */
export function OutletLinks(props: {
	outlets: FloorplanOutletJson[]
	/** Name of a local port by id. */
	portName: (ifaceId: number) => string | undefined
}): JSX.Element {
	return (
		<Show when={props.outlets.length > 0}>
			<dt>{t('entity.outlet.one')}</dt>
			<dd>
				<For each={props.outlets}>
					{(outlet: FloorplanOutletJson, index: () => number) => (
						<>
							<Show when={index() > 0}>{', '}</Show>
							<Show when={props.portName(outlet.local_interface_id)}>
								{(name: () => string) => (
									<>
										<code>{name()}</code>
										{' → '}
									</>
								)}
							</Show>
							<a href={`/devices/${outlet.port.device_id}`}>
								{outlet.port.device_name} {outlet.port.name}
							</a>{' '}
							(
							<a
								href={floorplanHref(outlet.drawing_id, {
									interface: outlet.interface_id,
								})}
							>
								{outlet.owner_name}
							</a>
							)
						</>
					)}
				</For>
			</dd>
		</Show>
	)
}
