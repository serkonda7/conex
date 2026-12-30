import { IconBan, IconCircleCheck } from '@tabler/icons-solidjs'
import { createMemo, For, type JSX, Show } from 'solid-js'
import { type IntegrationJson, type LinkBoardLocal, unlink_external } from '../../api/integrations'
import { Empty, Loading } from '../../components/feedback'
import { IconLabel } from '../../components/icon_label'
import { t, tp } from '../../i18n'
import { findingKindLabel, providerLabel } from '../../i18n/labels'
import { createRecord } from '../../lib/resource'
import { can, canGlobal } from '../../lib/session'
import {
	type Column,
	columnOf,
	isTopLevel,
	type Kind,
	linkedName,
	linkValue,
	loadBoards,
	rowKey,
	stateOf,
} from './boards'
import { clearSuggestions, groupIssues, type Issue, type IssueGroup, keepIssues } from './findings'
import { createIssueActions, IssueDetails } from './issue_actions'
import { final, setLinkValue, type Writer } from './link_writes'

/**
 * Open issues, one entry per object with what every integration reports about
 * it, settled in place.
 */
export function OpenList(props: {
	/** Issues after all filters. */
	issues: Issue[]
	writer: Writer
	/** Names the tenant of each object: the list covers several. */
	showTenant: boolean
	setError: (message: string | null) => void
}): JSX.Element {
	const actions = createIssueActions({
		writer: props.writer,
		setError: props.setError,
	})
	// Unchanged issues and groups keep their elements when a write refreshes the
	// report, so an open picker further down stays open.
	const issues = createMemo((prev: Issue[]) => keepIssues(prev, props.issues), [])
	const groups = createMemo(() => new Map(groupIssues(issues()).map((g) => [g.key, g])))
	const keys = createMemo(() => [...groups().keys()])
	const suggestions = createMemo(() =>
		clearSuggestions(props.issues).filter((i) =>
			isTopLevel(i.kind) ? canGlobal('integrations.write') : can('integrations.write'),
		),
	)

	const line = (issue: Issue): JSX.Element => (
		<li class="issue-line">
			<span class="issue-provider">{providerLabel(issue.provider)}</span>
			<span class="issue-text">
				<span class="badge">{findingKindLabel(issue.finding.kind, issue.provider)}</span>{' '}
				<IssueDetails issue={issue} />
			</span>
			<span class="issue-buttons">{actions.buttons(issue)}</span>
		</li>
	)

	const section = (group: () => IssueGroup): JSX.Element => (
		<section class="issue-group" aria-label={group().name}>
			<div class="issue-object">
				<Show when={group().href} fallback={<b>{group().name}</b>}>
					{(href: () => string): JSX.Element => <a href={href()}>{group().name}</a>}
				</Show>
				<small class="text-muted">
					{[
						group().href === null ? t('integration.onlyExternal') : null,
						props.showTenant && group().kind !== 'tenant' ? group().tenant_name : null,
					]
						.filter(Boolean)
						.join(' · ')}
				</small>
			</div>
			<ul>
				<For each={group().issues}>{line}</For>
			</ul>
		</section>
	)

	return (
		<>
			<Show when={suggestions().length > 1}>
				<div class="issue-bulk">
					<button
						type="button"
						class="btn-small"
						disabled={props.writer.pending()}
						onClick={() =>
							void props.writer.runAll(
								(count) => tp('integration.doneLinkedAll', count),
								suggestions().map((issue) => () => actions.accept(issue)),
							)
						}
					>
						{tp('matching.acceptAll', suggestions().length)}
					</button>
				</div>
			</Show>
			<Show
				when={keys().length > 0}
				fallback={<Empty message={t('integration.nothingOpen')} />}
			>
				<div class="issue-list">
					<For each={keys()}>
						{(key: string): JSX.Element => {
							const group = createMemo(
								(prev: IssueGroup | undefined) => groups().get(key) ?? prev,
							)
							return <Show when={group()}>{section}</Show>
						}}
					</For>
				</div>
			</Show>
			{actions.dialogs()}
		</>
	)
}

/** One finished object: linked or ignored in every integration that knows its kind. */
interface CompletedRow {
	key: string
	name: string
	cells: { column: Column; text: string; ignored: boolean; restore: (() => void) | null }[]
}

/**
 * Finished objects of one level, loaded on demand: nothing left to do in the
 * given integrations. Ignored ones, external objects included, can be restored.
 */
export function CompletedList(props: {
	integrations: IntegrationJson[]
	kinds: Kind[]
	tenant: number | null
	/** Objects with open issues (`kind:id`): not finished. */
	openObjects: Set<string>
	search: string
	writer: Writer
	setError: (message: string | null) => void
}): JSX.Element {
	return (
		<section class="completed-list" aria-labelledby="completed-title">
			<h3 id="completed-title">{t('integration.completed')}</h3>
			<For each={props.kinds}>
				{(kind: Kind): JSX.Element => <CompletedKind {...props} kind={kind} />}
			</For>
		</section>
	)
}

function CompletedKind(props: {
	kind: Kind
	integrations: IntegrationJson[]
	tenant: number | null
	openObjects: Set<string>
	search: string
	writer: Writer
	setError: (message: string | null) => void
}): JSX.Element {
	const { kind, writer } = props
	const [boards] = createRecord(
		() => {
			const providers = props.integrations
				.filter((i) =>
					kind === 'employee'
						? i.capabilities.employees
						: kind === 'device' || i.capabilities.link_level === kind,
				)
				.map((i) => i.provider)
			return providers.length === 0
				? null
				: { providers, kind, tenant: isTopLevel(kind) ? null : props.tenant }
		},
		loadBoards,
		props.setError,
	)
	const editable = isTopLevel(kind) ? canGlobal('integrations.write') : can('integrations.write')

	const rows = createMemo((): CompletedRow[] => {
		const columns = (boards() ?? []).map(columnOf).filter((c) => c.usable)
		const objects = new Map<string, LinkBoardLocal>()
		for (const column of columns) {
			for (const local of column.board.local) {
				if (local.active) {
					objects.set(rowKey(local.id, local.vm), local)
				}
			}
		}
		const out: CompletedRow[] = []
		for (const [key, object] of objects) {
			// The report leaves virtual machines out, so their state decides alone.
			if (object.vm !== true && props.openObjects.has(`${kind}:${object.id}`)) {
				continue
			}
			const cells = columns.flatMap((column) => {
				const local = column.local.get(key)
				return local ? [{ column, local, state: stateOf(linkValue(local)) }] : []
			})
			if (cells.some((c) => c.state === 'open')) {
				continue
			}
			out.push({
				key,
				name: object.name,
				cells: cells.map(({ column, local, state }) => ({
					column,
					ignored: state === 'ignored',
					text: state === 'ignored' ? t('matching.ignore') : linkedName(column, local),
					restore:
						state === 'ignored' && editable && local.link_id !== null
							? (): void => {
									void writer.run(restored(object.name), () =>
										setLinkValue(
											{
												provider: column.provider,
												type: local.vm ? 'virtual_machine' : kind,
												id: local.id,
												from: linkValue(local),
												link_id: local.link_id,
											},
											'',
										),
									)
								}
							: null,
				})),
			})
		}
		for (const column of columns) {
			for (const external of column.board.external) {
				const linkId = external.link_id
				if (external.state !== 'ignored' || linkId === null) {
					continue
				}
				out.push({
					key: `${column.provider}:${external.external_id}`,
					name: external.name,
					cells: [
						{
							column,
							ignored: true,
							text: t('matching.ignore'),
							restore: editable
								? (): void => {
										void writer.run(restored(external.name), () =>
											final(unlink_external(column.provider, linkId)),
										)
									}
								: null,
						},
					],
				})
			}
		}
		const needle = props.search
		return out
			.filter((row) =>
				[row.name, ...row.cells.map((c) => c.text)].some((v) =>
					v.toLowerCase().includes(needle),
				),
			)
			.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
	})
	const restored = (name: string): string => t('integration.doneRestored', { name })

	return (
		<Show when={!boards.loading} fallback={<Loading message={t('integration.loadingBoard')} />}>
			<Show when={rows().length > 0}>
				<div class="issue-list">
					<For each={rows()}>
						{(row: CompletedRow): JSX.Element => (
							<div class="issue-group">
								<b class="issue-object">{row.name}</b>
								<ul>
									<For each={row.cells}>
										{(cell: CompletedRow['cells'][number]): JSX.Element => (
											<li class="issue-line">
												<span class="issue-provider">
													{providerLabel(cell.column.provider)}
												</span>
												<span class="issue-text">
													<span
														class={
															cell.ignored
																? 'text-muted'
																: 'text-success'
														}
													>
														<IconLabel
															icon={
																cell.ignored
																	? IconBan
																	: IconCircleCheck
															}
														>
															{cell.text}
														</IconLabel>
													</span>
												</span>
												<span class="issue-buttons">
													<Show when={cell.restore}>
														{(
															restore: () => () => void,
														): JSX.Element => (
															<button
																type="button"
																class="btn-small"
																disabled={writer.pending()}
																onClick={() => restore()()}
															>
																{t('integration.restore')}
															</button>
														)}
													</Show>
												</span>
											</li>
										)}
									</For>
								</ul>
							</div>
						)}
					</For>
				</div>
			</Show>
		</Show>
	)
}
