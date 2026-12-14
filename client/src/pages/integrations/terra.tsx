import { IconChevronDown, IconChevronRight, IconSearch } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import { backupState, type TerraPreview, type TerraTarget } from 'shared/src/schemas'
import { type Accessor, createMemo, createSignal, For, type JSX, type Setter, Show } from 'solid-js'
import { failed } from '../../api/client'
import { fetch_device_list } from '../../api/devices'
import { fetch_terra_last_import, preview_terra } from '../../api/integrations'
import { set_object_module } from '../../api/modules'
import { BackupJobList } from '../../components/backup_jobs'
import { InlineError } from '../../components/feedback'
import { useSort } from '../../components/list_page'
import { locale, t, tp } from '../../i18n'
import { createRecord } from '../../lib/resource'
import { canGlobal } from '../../lib/session'
import { formatTime } from '../../lib/time'
import { LastImport } from './terra_card'

function targetKey(target: TerraTarget): string {
	return `${target.kind}-${target.id}`
}

function targetLabel(target: TerraTarget): string {
	return [
		target.tenant,
		target.name,
		`${tp(target.kind === 'device' ? 'noun.device' : 'noun.virtualMachine', 1)} #${target.id}`,
	]
		.filter(Boolean)
		.join(' · ')
}

function size(value: number | null): string {
	return value === null ? '—' : value.toLocaleString(locale(), { maximumFractionDigits: 9 })
}

function reviewRow(item: TerraPreview, unique: boolean): ReviewRow {
	const [target, select] = createSignal<TerraTarget | undefined>(
		unique && item.size_gb !== null && item.matches.length === 1 ? item.matches[0] : undefined,
	)
	const [saved, setSaved] = createSignal(false)
	return { item, target, select, saved, setSaved }
}
interface ReviewRow {
	item: TerraPreview
	target: Accessor<TerraTarget | undefined>
	select: Setter<TerraTarget | undefined>
	saved: Accessor<boolean>
	setSaved: Setter<boolean>
}

function TargetPicker(props: { row: ReviewRow; disabled: boolean }): JSX.Element {
	const [searching, setSearching] = createSignal(false)
	const [extra, setExtra] = createSignal<TerraTarget[]>([])
	const [error, setError] = createSignal<string | null>(null)
	const [loading, setLoading] = createSignal(false)
	const selectedLabel = (): string | undefined => {
		const target = props.row.target()
		return target ? targetLabel(target) : undefined
	}
	const options = createMemo(() => {
		const targets = new Map<string, TerraTarget>()
		for (const target of [...props.row.item.matches, ...extra(), props.row.target()]) {
			if (target) {
				targets.set(targetKey(target), target)
			}
		}
		return targets
	})
	async function handleSearch(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		const search = String(new FormData(e.currentTarget as HTMLFormElement).get('search')).trim()
		if (!search) {
			return
		}
		setLoading(true)
		setError(null)
		try {
			const result = await fetch_device_list({ search, limit: 200 })
			if (Result.isError(result)) {
				setError(result.error.message)
				return
			}
			setExtra(
				result.value.items.map((row) => ({
					id: row.id,
					kind: row.kind,
					name: row.name,
					tenant: row.tenant_name,
					...backupState(row.modules.backup),
				})),
			)
			if (!result.value.items.length) {
				setError(t('terra.none'))
			}
		} catch {
			setError(failed.list('noun.device'))
		} finally {
			setLoading(false)
		}
	}
	return (
		<fieldset class="terra-picker" disabled={props.disabled}>
			<div>
				<select
					aria-label={`${t('terra.target')} · ${props.row.item.report.computer}`}
					title={selectedLabel()}
					onChange={(e: Event & { currentTarget: HTMLSelectElement }) =>
						props.row.select(options().get(e.currentTarget.value))
					}
				>
					<option value="">
						{props.row.target()
							? t('terra.skip')
							: `${t('terra.skip')} · ${t(options().size ? 'terra.choose' : 'terra.none')}`}
					</option>
					<For each={[...options().values()]}>
						{(target: TerraTarget) => (
							<option
								value={targetKey(target)}
								selected={props.row.target() === target}
							>
								{targetLabel(target)}
							</option>
						)}
					</For>
				</select>
				<button
					type="button"
					class="icon-btn"
					title={t('terra.search')}
					aria-label={t('terra.search')}
					aria-expanded={searching()}
					onClick={() => setSearching(!searching())}
				>
					<IconSearch size={16} />
				</button>
			</div>
			<Show when={searching()}>
				<form onSubmit={handleSearch}>
					<input
						type="search"
						name="search"
						required
						maxLength={200}
						aria-label={t('terra.search')}
					/>
					<button type="submit" disabled={loading()}>
						{t('common.search')}
					</button>
				</form>
				<InlineError message={error()} />
			</Show>
		</fieldset>
	)
}

function ComputerRow(props: { row: ReviewRow; busy: boolean }): JSX.Element {
	const [expanded, setExpanded] = createSignal(false)
	const row = props.row
	const report = row.item.report
	return (
		<>
			<tr>
				<th scope="row">
					<button
						type="button"
						class="terra-computer"
						aria-expanded={expanded()}
						title={t('terra.jobs')}
						onClick={() => setExpanded(!expanded())}
					>
						<Show when={expanded()} fallback={<IconChevronRight size={16} />}>
							<IconChevronDown size={16} />
						</Show>
						{report.computer}
						<Show when={row.saved()}>
							<span aria-hidden="true">✓</span>
							<span class="visually-hidden">{t('integration.saved')}</span>
						</Show>
					</button>
				</th>
				<td>{report.site || '—'}</td>
				<td class="terra-number" data-label={t('terra.current')}>
					{size(row.target()?.size_gb ?? null)}
				</td>
				<td class="terra-number" data-label={t('terra.new')}>
					<strong>{size(row.item.size_gb)}</strong>
				</td>
				<td class="terra-target">
					<Show
						when={row.item.size_gb !== null}
						fallback={<span>{t('terra.missing')}</span>}
					>
						<TargetPicker row={row} disabled={props.busy || row.saved()} />
					</Show>
				</td>
			</tr>
			<Show when={expanded()}>
				<tr>
					<td colspan={5}>
						<div class="terra-jobs">
							<BackupJobList report={report} />
						</div>
					</td>
				</tr>
			</Show>
		</>
	)
}

const columns = ['computer', 'source', 'current', 'new', 'target'] as const
type SortKey = (typeof columns)[number]

function sortValue(row: ReviewRow, key: SortKey): string | number | null {
	switch (key) {
		case 'computer':
			return row.item.report.computer
		case 'source':
			return row.item.report.site || null
		case 'current':
			return row.target()?.size_gb ?? null
		case 'new':
			return row.item.size_gb
		case 'target': {
			const target = row.target()
			return target ? targetLabel(target) : null
		}
	}
}

export function TerraPage(): JSX.Element {
	const [rows, setRows] = createSignal<ReviewRow[]>([])
	const [busy, setBusy] = createSignal(false)
	const [error, setError] = createSignal<string | null>(null)
	const allowed = (): boolean => canGlobal('integrations.manage') && canGlobal('edit')
	const [last, { refetch: refetchLast }] = createRecord(
		allowed,
		fetch_terra_last_import,
		setError,
	)
	const { sort, order, handleSort, clearSort } = useSort<SortKey>('terra', 'source')
	const sortedRows = createMemo(() => {
		const key = sort()
		if (!key || !columns.includes(key)) {
			return rows()
		}
		const direction = order() === 'asc' ? 1 : -1
		const collator = new Intl.Collator(locale(), { numeric: true, sensitivity: 'base' })
		// Keep empty values last in both directions and ties in CSV order.
		return rows()
			.map((row) => ({ row, value: sortValue(row, key) }))
			.sort(({ value: a }, { value: b }) => {
				if (a === null || b === null) {
					return Number(a === null) - Number(b === null)
				}
				return (
					direction *
					(typeof a === 'number' && typeof b === 'number'
						? a - b
						: collator.compare(String(a), String(b)))
				)
			})
			.map((entry) => entry.row)
	})
	function changeSort(key: SortKey): void {
		if (sort() === key && order() === 'desc') {
			clearSort()
		} else {
			handleSort(key)
		}
	}
	// Latest stored report among the matches: warn when this file is not newer.
	const stale = createMemo(() => {
		const latest = rows()
			.flatMap((row) => row.item.matches)
			.reduce<TerraTarget | undefined>(
				(best, target) =>
					target.file_modified !== null &&
					target.file_modified > (best?.file_modified ?? -1)
						? target
						: best,
				undefined,
			)
		const modified = rows()[0]?.item.report.file_modified
		return latest?.file_modified != null &&
			modified !== undefined &&
			modified <= latest.file_modified
			? latest
			: undefined
	})
	const selected = createMemo(() => rows().filter((row) => row.target() && !row.saved()))
	const done = createMemo(() => rows().filter((row) => row.saved()).length)
	const duplicate = createMemo(() => {
		const ids = new Set<string>()
		for (const row of rows()) {
			const target = row.target()
			if (!target) {
				continue
			}
			const id = targetKey(target)
			if (ids.has(id)) {
				return true
			}
			ids.add(id)
		}
		return false
	})

	async function upload(file: File): Promise<void> {
		setBusy(true)
		setRows([])
		setError(null)
		try {
			const result = await preview_terra(file)
			if (Result.isError(result)) {
				setError(result.error.message)
				return
			}
			const counts = new Map<string, number>()
			for (const { report } of result.value) {
				const key = report.computer.toLowerCase()
				counts.set(key, (counts.get(key) ?? 0) + 1)
			}
			setRows(
				result.value.map((item) =>
					reviewRow(item, counts.get(item.report.computer.toLowerCase()) === 1),
				),
			)
		} catch {
			setError(t('api.uploadFailed', { name: file.name }))
		} finally {
			setBusy(false)
		}
	}

	async function apply(): Promise<void> {
		if (busy() || duplicate()) {
			return
		}
		setBusy(true)
		setError(null)
		try {
			for (const row of selected()) {
				const target = row.target()
				if (!target || row.item.size_gb === null) {
					continue
				}
				const result = await set_object_module(target.kind, target.id, 'backup', {
					size_gb: row.item.size_gb,
					report: row.item.report,
				})
				if (Result.isError(result)) {
					setError(`${targetLabel(target)} · ${result.error.message}`)
					return
				}
				row.setSaved(true)
			}
		} catch {
			setError(t('terra.failed'))
		} finally {
			setBusy(false)
			void refetchLast()
		}
	}

	return (
		<div class="integrations-page" aria-busy={busy()}>
			<h2>{t('module.backup')}</h2>
			<p class="terra-last-import">
				<LastImport at={last.loading ? undefined : last()} detailed />
			</p>
			<Show when={allowed()} fallback={<InlineError message={t('terra.denied')} />}>
				<div class="terra-toolbar">
					<label>
						{t('terra.file')}{' '}
						<input
							type="file"
							accept=".csv,text/csv"
							disabled={busy()}
							onChange={(e: Event & { currentTarget: HTMLInputElement }) => {
								const file = e.currentTarget.files?.[0]

								if (file) {
									void upload(file)
								}
							}}
						/>
					</label>
					<Show when={rows().length}>
						<button
							type="button"
							disabled={busy() || duplicate() || !selected().length}
							onClick={() => void apply()}
						>
							{t('terra.import', { count: selected().length })}
						</button>
						<Show when={done()}>
							<span role="status">{t('terra.done', { count: done() })}</span>
						</Show>
					</Show>
				</div>
				<Show when={stale()}>
					{(latest: Accessor<TerraTarget>) => (
						<InlineError
							message={t('terra.stale', {
								file: formatTime(latest().file_modified ?? 0),
								uploaded: formatTime(latest().uploaded_at ?? 0),
							})}
						/>
					)}
				</Show>
				<InlineError message={duplicate() ? t('terra.duplicate') : null} />
				<InlineError message={error()} alert />
				<Show when={rows().length}>
					<div class="matching-scroll terra-review">
						<table class="matching-table">
							<thead>
								<tr>
									<For each={columns}>
										{(key: SortKey) => (
											<th
												scope="col"
												classList={{
													'terra-number':
														key === 'current' || key === 'new',
													'terra-target': key === 'target',
												}}
												aria-sort={
													sort() === key
														? order() === 'asc'
															? 'ascending'
															: 'descending'
														: 'none'
												}
											>
												<button
													type="button"
													class="data-table-sort"
													onClick={() => changeSort(key)}
												>
													{t(`terra.${key}`)}
													<span
														class="data-table-sort-indicator"
														aria-hidden="true"
													>
														{sort() !== key
															? ''
															: order() === 'asc'
																? '▲'
																: '▼'}
													</span>
												</button>
											</th>
										)}
									</For>
								</tr>
							</thead>
							<tbody>
								<For each={sortedRows()}>
									{(row: ReviewRow) => <ComputerRow row={row} busy={busy()} />}
								</For>
							</tbody>
						</table>
					</div>
				</Show>
			</Show>
		</div>
	)
}
