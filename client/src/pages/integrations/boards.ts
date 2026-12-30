/** Link boards of the enabled integrations, as the "Links" table and the pickers read them. */
import type { ComboboxOption } from '@serkonda7/solid-components'
import { IconBan } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import {
	fetch_link_board,
	type IntegrationProvider,
	type LinkBoard,
	type LinkBoardExternal,
	type LinkBoardLocal,
} from '../../api/integrations'
import { t, tp } from '../../i18n'

export type Kind = LinkBoard['entity_type']

/** Tenants and sites: linked to external tenants, listed in full for global users. */
export function isTopLevel(kind: Kind): boolean {
	return kind === 'tenant' || kind === 'site'
}

export function kindNoun(kind: Kind, count: number): string {
	switch (kind) {
		case 'tenant':
			return tp('entity.tenant', count)
		case 'site':
			return tp('entity.site', count)
		case 'device':
			return tp('entity.device', count)
		case 'employee':
			return tp('entity.employee', count)
	}
}

/** Link value of "missing in the external system". */
export const IGNORE = '__ignore'

export type CellState = 'linked' | 'ignored' | 'open'

/** What an object is in one system: an external id, `IGNORE`, or `''` while open. */
export function linkValue(local: LinkBoardLocal): string {
	return local.ignored ? IGNORE : (local.external_id ?? '')
}

export function stateOf(value: string): CellState {
	return value === IGNORE ? 'ignored' : value === '' ? 'open' : 'linked'
}

/** VMs share the device board but have their own ids. */
export function rowKey(id: number, vm?: boolean): string {
	return vm ? `vm-${id}` : String(id)
}

/** One integration's board, with lookups by conex object and external id. */
export interface Column {
	provider: IntegrationProvider
	board: LinkBoard
	/** False while the tenant of a device/employee board is not linked there. */
	usable: boolean
	local: Map<string, LinkBoardLocal>
	external: Map<string, LinkBoardExternal>
}

export function columnOf(board: LinkBoard): Column {
	return {
		provider: board.provider,
		board,
		usable: isTopLevel(board.entity_type) || board.external_tenants.length > 0,
		local: new Map(board.local.map((r) => [rowKey(r.id, r.vm), r])),
		external: new Map(board.external.map((r) => [r.external_id, r])),
	}
}

export interface BoardSource {
	provider: IntegrationProvider
	kind: Kind
	tenant: number | null
}

/** Shared loader of one board, so pickers reuse its cache entry. */
export function loadBoard(source: BoardSource): Promise<Result<LinkBoard, Error>> {
	return fetch_link_board(source.provider, source.kind, source.tenant ?? undefined)
}

/** Boards of one level from every given integration, in the given order. */
export async function loadBoards(source: {
	providers: IntegrationProvider[]
	kind: Kind
	tenant: number | null
}): Promise<Result<LinkBoard[], Error>> {
	const results = await Promise.all(
		source.providers.map((provider) =>
			loadBoard({ provider, kind: source.kind, tenant: source.tenant }),
		),
	)
	const boards: LinkBoard[] = []
	for (const res of results) {
		if (Result.isError(res)) {
			return Result.err(res.error)
		}
		boards.push(res.value)
	}
	return Result.ok(boards)
}

/** Name of the linked external object; one that is gone stays readable by its id. */
export function linkedName(column: Column, local: LinkBoardLocal): string {
	const id = local.external_id ?? ''
	return (
		column.external.get(id)?.name ??
		local.external_name ??
		t('integration.staleExternal', { id })
	)
}

/** Picker entries of an object: "ignore", its current link and the free external objects. */
export function linkOptions(column: Column, local: LinkBoardLocal | undefined): ComboboxOption[] {
	const current = local?.external_id ?? null
	const options: ComboboxOption[] = [
		{ value: IGNORE, label: t('matching.ignore'), icon: IconBan },
	]
	for (const row of column.board.external) {
		if (row.external_id !== current && row.state !== null) {
			continue
		}
		const detail = [row.detail, row.serial, row.active ? null : t('integration.inactive')]
			.filter((part) => part !== null && part !== '')
			.join(' · ')
		options.push({
			value: row.external_id,
			label: row.name,
			detail: detail === '' ? undefined : detail,
		})
	}
	if (local && current !== null && !local.ignored && !column.external.has(current)) {
		options.push({ value: current, label: linkedName(column, local) })
	}
	return options
}

/** Picker entries of an external object: unlinked and ignored conex objects, by `rowKey`. */
export function localOptions(column: Column): ComboboxOption[] {
	return column.board.local
		.filter((local) => local.active && stateOf(linkValue(local)) !== 'linked')
		.map((local) => {
			const detail = [
				local.ignored ? t('matching.ignore') : null,
				local.vm ? t('matching.vmBadge') : null,
				local.detail,
				local.serial,
			]
				.filter(Boolean)
				.join(' · ')
			return {
				value: rowKey(local.id, local.vm),
				label: local.name,
				detail: detail === '' ? undefined : detail,
			}
		})
}

/** Unambiguous suggestion of an open object whose partner is still free. */
export function suggestionOf(
	column: Column,
	local: LinkBoardLocal | undefined,
): { external: LinkBoardExternal; via: string } | null {
	if (!local?.suggestion || linkValue(local) !== '') {
		return null
	}
	const external = column.external.get(local.suggestion.external_id)
	return external && external.state === null ? { external, via: local.suggestion.via } : null
}
