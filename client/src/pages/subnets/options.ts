import type { VlanListRow } from '../../api/vlans'
import type { FormOption } from '../../components/form'

/** VLAN rows as options, named by ID and name. */
export function vlanOptions(rows: readonly VlanListRow[] | undefined): FormOption[] {
	return (rows ?? []).map((row) => ({
		value: String(row.id),
		label: `${row.vid} ${row.name}`,
	}))
}
