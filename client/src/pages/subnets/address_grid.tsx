import {
	type Cidr,
	cidrContains,
	formatIp,
	type IpRangeKind,
	parseCidr,
	parseIp,
	usableSpan,
} from 'shared/src/schemas'
import { createMemo, For, type JSX, Show } from 'solid-js'
import type { SubnetDetailJson } from '../../api/subnets'
import { t, tp } from '../../i18n'
import { ipRangeKindLabel } from '../../i18n/labels'

/** Smallest prefix drawn: 256 addresses. */
const MIN_PREFIX = 24

type CellState = 'used' | 'issue' | 'gateway' | 'unusable' | 'subnet' | 'free' | IpRangeKind

interface Cell {
	address: string
	/** Last octet. */
	host: string
	state: CellState
	title: string
}

const STATE_LABELS: Record<Exclude<CellState, IpRangeKind>, () => string> = {
	used: () => t('subnet.cell.used'),
	issue: () => t('subnet.cell.issue'),
	gateway: () => t('subnet.gateway'),
	unusable: () => t('subnet.cell.unusable'),
	subnet: () => tp('entity.subnet', 1),
	free: () => t('subnet.cell.free'),
}

const stateLabel = (state: CellState): string =>
	Object.hasOwn(STATE_LABELS, state)
		? STATE_LABELS[state as keyof typeof STATE_LABELS]()
		: ipRangeKindLabel(state as IpRangeKind)

const LEGEND: readonly CellState[] = [
	'free',
	'used',
	'gateway',
	'static',
	'dhcp',
	'reserved',
	'subnet',
	'issue',
]

function cellsOf(cidr: Cidr, detail: SubnetDetailJson): Cell[] {
	const usable = usableSpan(cidr)
	const children = detail.children.flatMap((child) => {
		const net = parseCidr(child.cidr)
		return net ? [{ child, net }] : []
	})
	return Array.from({ length: Number(cidr.end - cidr.start) + 1 }, (_, i): Cell => {
		const value = cidr.start + BigInt(i)
		const address = formatIp(4, value)
		const cell = (state: CellState, detailText: string | null): Cell => ({
			address,
			host: address.slice(address.lastIndexOf('.') + 1),
			state,
			title: [address, stateLabel(state), detailText].filter(Boolean).join(' · '),
		})
		const uses = detail.addresses.filter((u) => u.address === address)
		const [use] = uses
		if (use) {
			const owners = uses.map((u) => u.port?.owner_name ?? u.reservation?.name)
			const issue = uses.some((u) => u.issues.length > 0)
			return cell(
				issue ? 'issue' : use.gateway ? 'gateway' : 'used',
				owners.filter(Boolean).join(', '),
			)
		}
		const inside = children.find(({ net }) => cidrContains(net, { family: 4, value }))
		if (inside) {
			return cell('subnet', inside.child.cidr)
		}
		if (value < usable.start || value > usable.end) {
			return cell('unusable', null)
		}
		const range = detail.ranges.find((r) => {
			const start = parseIp(r.start_ip)
			const end = parseIp(r.end_ip)
			return start && end && start.value <= value && value <= end.value
		})
		return range ? cell(range.kind, range.description) : cell('free', null)
	})
}

/**
 * One cell per address of an IPv4 subnet of up to 256 addresses, nothing for
 * others. Unused cells open the reservation dialog; the tables below list
 * the same data, so the cells stay out of the tab order.
 */
export function AddressGrid(props: {
	cidr: string
	detail: SubnetDetailJson
	/** Omitted without edit permission. */
	on_reserve?: (address: string) => void
}): JSX.Element {
	const cells = createMemo((): Cell[] => {
		const cidr = parseCidr(props.cidr)
		return cidr?.family === 4 && cidr.prefix >= MIN_PREFIX ? cellsOf(cidr, props.detail) : []
	})
	const legend = (): CellState[] =>
		LEGEND.filter((state) => cells().some((cell) => cell.state === state))
	const reservable = (cell: Cell): boolean =>
		props.on_reserve !== undefined && ['free', 'static', 'dhcp'].includes(cell.state)
	return (
		<Show when={cells().length > 0}>
			<section class="ip-grid-section" aria-label={t('subnet.grid')}>
				<div class="ip-grid">
					<For each={cells()}>
						{(cell: Cell): JSX.Element => (
							<button
								type="button"
								tabIndex={-1}
								class={`ip-cell ip-cell-${cell.state}`}
								title={cell.title}
								aria-label={cell.title}
								disabled={!reservable(cell)}
								onClick={() => props.on_reserve?.(cell.address)}
							>
								{cell.host}
							</button>
						)}
					</For>
				</div>
				<ul class="ip-grid-legend">
					<For each={legend()}>
						{(state: CellState): JSX.Element => (
							<li>
								<span class={`ip-cell ip-cell-${state}`} aria-hidden="true" />
								{stateLabel(state)}
							</li>
						)}
					</For>
				</ul>
			</section>
		</Show>
	)
}
