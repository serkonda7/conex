import { IconChevronDown, IconChevronRight } from '@tabler/icons-solidjs'
import { type JSX, Show } from 'solid-js'

/**
 * Ancestors of `row`, nearest first, from the parent links within `rows`.
 * The visited set keeps a malformed response from looping forever.
 */
function* ancestors<T extends { id: number; parent_id: number | null }>(
	byId: Map<number, T>,
	row: T,
): Generator<T> {
	const visited = new Set<number>([row.id])
	let parent = row.parent_id
	while (parent !== null && !visited.has(parent)) {
		visited.add(parent)
		const node = byId.get(parent)
		if (!node) {
			return
		}
		yield node
		parent = node.parent_id
	}
}

/** Ancestor labels of each row, outermost first, from the parent links within `rows`. */
export function treeAncestors<T extends { id: number; parent_id: number | null; name: string }>(
	rows: readonly T[],
	label: (row: T) => string = (row: T): string => row.name,
): Map<number, string[]> {
	const byId = new Map(rows.map((r) => [r.id, r]))
	const out = new Map<number, string[]>()
	for (const row of rows) {
		out.set(row.id, [...ancestors(byId, row)].map(label).reverse())
	}
	return out
}

/** Full `parent > child` path of each row, from the parent links within `rows`. */
export function treePaths<T extends { id: number; parent_id: number | null; name: string }>(
	rows: readonly T[],
	label: (row: T) => string = (row: T): string => row.name,
): Map<number, string> {
	const ancestorsById = treeAncestors(rows, label)
	const out = new Map<number, string>()
	for (const row of rows) {
		out.set(row.id, [...(ancestorsById.get(row.id) ?? []), label(row)].join(' > '))
	}
	return out
}

/** `ids` plus the ids of all their descendants within `rows`. */
export function treeSubtrees(
	rows: readonly { id: number; parent_id: number | null }[],
	ids: Iterable<number>,
): Set<number> {
	const out = new Set(ids)
	let size: number
	do {
		size = out.size
		for (const row of rows) {
			if (row.parent_id !== null && out.has(row.parent_id)) {
				out.add(row.id)
			}
		}
	} while (out.size > size)
	return out
}

/** Effective icon of each row: its own, else the nearest ancestor's. */
export function treeIcons(
	rows: readonly { id: number; parent_id: number | null; icon: string | null }[],
): Map<number, string | null> {
	const byId = new Map(rows.map((r) => [r.id, r]))
	const out = new Map<number, string | null>()
	for (const row of rows) {
		let icon = row.icon
		if (icon === null) {
			for (const node of ancestors(byId, row)) {
				if (node.icon != null) {
					icon = node.icon
					break
				}
			}
		}
		out.set(row.id, icon)
	}
	return out
}

/** Collapse toggle of a tree row; rows without children keep its space empty. */
export interface TreeToggle {
	hasChildren: boolean
	collapsed: boolean
	/** Accessible name of the button (`Collapse Server`). */
	label: string
	onToggle: () => void
}

/**
 * Name cell indented by its depth, with tree guides for child rows. With
 * `toggle` every row gets a chevron slot, so child guides line up under
 * their parent's chevron.
 */
export function TreeName(props: {
	depth: number
	toggle?: TreeToggle
	children: JSX.Element
}): JSX.Element {
	return (
		<div
			class={`tree-name${props.depth > 0 ? ' tree-child' : ''}`}
			style={{ '--tree-depth': props.depth }}
		>
			<Show when={props.toggle}>
				{(toggle: () => TreeToggle): JSX.Element => (
					<span class="tree-toggle">
						<Show when={toggle().hasChildren}>
							<button
								type="button"
								class="tree-toggle-btn"
								aria-expanded={!toggle().collapsed}
								aria-label={toggle().label}
								title={toggle().label}
								onClick={(): void => toggle().onToggle()}
							>
								<Show
									when={toggle().collapsed}
									fallback={<IconChevronDown size={14} />}
								>
									<IconChevronRight size={14} />
								</Show>
							</button>
						</Show>
					</span>
				)}
			</Show>
			{props.children}
		</div>
	)
}
