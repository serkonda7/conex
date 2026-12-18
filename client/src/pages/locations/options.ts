/**
 * Location select options: the location's name as label and its ancestors
 * (`Hall > Floor`) as muted detail, in tree order (each location right after
 * its parent), so nested locations stay distinguishable and grouped, each
 * with its location type icon. Rows of several sites add their site as a
 * second detail column.
 */
import { IconMapPin } from '@tabler/icons-solidjs'
import type { FormOption } from '../../components/form'
import { treeAncestors } from '../../components/tree_name'
import { locationTypeIcon } from '../../lib/icons'

interface LocationNode {
	id: number
	parent_id: number | null
	name: string
	type: string
	site_id?: number
	site_name?: string
}

/**
 * Options for `rows`, kept in their input order among siblings (the roots
 * grouped by site when there are several). With `exclude`, that location and
 * its descendants are left out (a location cannot move under itself).
 */
export function locationOptions(rows: readonly LocationNode[], exclude?: number): FormOption[] {
	const ancestors = treeAncestors(rows)
	const multiSite = new Set(rows.map((r) => r.site_id)).size > 1
	const ids = new Set(rows.map((r) => r.id))
	const children = new Map<number | null, LocationNode[]>()
	for (const row of rows) {
		// A parent outside `rows` (another tenant's, say) makes it a root here.
		const parent = row.parent_id !== null && ids.has(row.parent_id) ? row.parent_id : null
		const list = children.get(parent)
		if (list) {
			list.push(row)
		} else {
			children.set(parent, [row])
		}
	}
	if (multiSite) {
		children.get(null)?.sort((a, b) => (a.site_name ?? '').localeCompare(b.site_name ?? ''))
	}
	const out: FormOption[] = []
	// The visited set keeps a malformed response from looping forever.
	const visited = new Set<number>()
	const walk = (parent: number | null): void => {
		for (const row of children.get(parent) ?? []) {
			if (row.id === exclude || visited.has(row.id)) {
				continue
			}
			visited.add(row.id)
			out.push({
				value: row.id,
				label: row.name,
				detail: [
					(ancestors.get(row.id) ?? []).join(' > '),
					...(multiSite ? [{ text: row.site_name ?? '', icon: IconMapPin }] : []),
				],
				icon: locationTypeIcon(row.type),
			})
			walk(row.id)
		}
	}
	walk(null)
	return out
}

/** A location of the list with the names of its ancestors and its site. */
interface DeskRow {
	id: number
	name: string
	type: string
	tenant_id: number
	site_name: string
	path: readonly string[]
}

/**
 * Options for desks: the name, then its ancestors and its site as detail
 * columns, sorted by the full path.
 */
export function deskOptions(rows: readonly DeskRow[]): FormOption[] {
	return rows
		.map((row) => ({ row, sortKey: [row.site_name, ...row.path, row.name].join(' > ') }))
		.sort((a, b) => a.sortKey.localeCompare(b.sortKey))
		.map(({ row }) => ({
			value: row.id,
			label: row.name,
			detail: [row.path.join(' > '), { text: row.site_name, icon: IconMapPin }],
			icon: locationTypeIcon(row.type),
		}))
}
