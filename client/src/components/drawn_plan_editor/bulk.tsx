/**
 * Editing many items at once: align and distribute buttons of the selection
 * card, and the panels to repeat items as a grid and to number desks, which
 * preview on the stage and replace the card while open.
 */
import {
	IconGridDots,
	IconLayoutAlignBottom,
	IconLayoutAlignCenter,
	IconLayoutAlignLeft,
	IconLayoutAlignMiddle,
	IconLayoutAlignRight,
	IconLayoutAlignTop,
	IconLayoutDistributeHorizontal,
	IconLayoutDistributeVertical,
	IconListNumbers,
} from '@tabler/icons-solidjs'
import {
	type Accessor,
	createEffect,
	createMemo,
	createSignal,
	For,
	type JSX,
	Match,
	on,
	Show,
	Switch,
} from 'solid-js'
import { Dynamic } from 'solid-js/web'
import { type MessageKey, t, tp } from '../../i18n'
import type { Point } from '../drawn_plan_geometry'
import { svgPoints } from '../drawn_plan_stage'
import { InlineError } from '../feedback'
import { type AlignTo, type Axis, createArrange } from './arrange'
import type { PlanData } from './data'
import type { ItemOps } from './items'
import { type DrawnPlanEditorProps, keyOf } from './model'
import { createNumbering, type NumberedSeat, type NumberOrder, type Pattern } from './numbering'
import { createRepeat, type Grid, type RepeatPlan } from './repeat'
import type { SelectionGeometry } from './selection'
import type { ToolSession } from './session'
import type { Snapping } from './snapping'
import type { PlanDraft } from './state'

type Panel = 'repeat' | 'number'

export interface BulkEdit {
	panel: Accessor<Panel | null>
	close: () => void
	/** Align and distribute buttons, for a selection with several alignable items. */
	arrangeRow: () => JSX.Element
	/** Buttons of the selection card that open the panels. */
	actions: () => JSX.Element
	panelView: () => JSX.Element
	/** What the open panel would do, drawn in the stage's SVG. */
	preview: () => JSX.Element
}

const ALIGN_BUTTONS: { to: AlignTo; icon: typeof IconGridDots; label: MessageKey }[] = [
	{ to: 'left', icon: IconLayoutAlignLeft, label: 'drawnPlan.alignLeft' },
	{ to: 'center', icon: IconLayoutAlignCenter, label: 'drawnPlan.alignCenter' },
	{ to: 'right', icon: IconLayoutAlignRight, label: 'drawnPlan.alignRight' },
	{ to: 'top', icon: IconLayoutAlignTop, label: 'drawnPlan.alignTop' },
	{ to: 'middle', icon: IconLayoutAlignMiddle, label: 'drawnPlan.alignMiddle' },
	{ to: 'bottom', icon: IconLayoutAlignBottom, label: 'drawnPlan.alignBottom' },
]

const DISTRIBUTE_BUTTONS: { axis: Axis; icon: typeof IconGridDots; label: MessageKey }[] = [
	{ axis: 'x', icon: IconLayoutDistributeVertical, label: 'drawnPlan.distributeX' },
	{ axis: 'y', icon: IconLayoutDistributeHorizontal, label: 'drawnPlan.distributeY' },
]

const STATUS_LABELS: Record<NumberedSeat['status'], MessageKey> = {
	link: 'drawnPlan.numberExists',
	create: 'drawnPlan.numberNew',
	used: 'drawnPlan.numberUsed',
	ambiguous: 'drawnPlan.numberAmbiguous',
}

interface GridInput {
	columns: string
	rows: string
	gapX: string
	gapY: string
	left: boolean
	up: boolean
}

/** Last values of the session: desks stand side by side, other items apart. */
const lastGrid: { desk: GridInput; other: GridInput } = {
	desk: { columns: '2', rows: '1', gapX: '0', gapY: '150', left: false, up: false },
	other: { columns: '2', rows: '1', gapX: '100', gapY: '100', left: false, up: false },
}
let lastPattern = { prefix: 'D-', first: '1', digits: '2', order: 'rows' as NumberOrder }

/** `value` as a whole number from `min` to `max`, else `null`. */
function whole(value: string, min: number, max: number): number | null {
	const n = Number(value)
	return value.trim() !== '' && Number.isInteger(n) && n >= min && n <= max ? n : null
}

export function createBulkEdit(deps: {
	props: DrawnPlanEditorProps
	draft: PlanDraft
	session: ToolSession
	data: PlanData
	snaps: Snapping
	geometry: SelectionGeometry
	itemOps: ItemOps
}): BulkEdit {
	const { selection, multiple, sheet } = deps.draft
	const { tool } = deps.session
	const { actionsBox } = deps.geometry
	const zoom = deps.props.zoom
	const arrange = createArrange(deps)
	const repeat = createRepeat({ draft: deps.draft, arrange })
	const numbering = createNumbering(deps)

	const [open, setOpen] = createSignal<{ panel: Panel; side: 'left' | 'right' } | null>(null)
	const panel = (): Panel | null => open()?.panel ?? null
	const close = (): void => {
		setOpen(null)
	}

	const [gridInput, setGridInput] = createSignal<GridInput>(lastGrid.other)
	const [pattern, setPattern] = createSignal({ ...lastPattern, relink: false })
	const [pending, setPending] = createSignal(false)

	// A panel belongs to the selection it was opened for.
	createEffect(
		on(
			() => selection().map(keyOf).join(),
			() => close(),
			{ defer: true },
		),
	)
	createEffect(
		on(tool, (current) => {
			if (current !== 'select' && current !== 'move') {
				close()
			}
		}),
	)

	const deskOnly = (): boolean =>
		repeat.items().every((item) => item.kind === 'desk' || item.kind === 'deskGroup')

	function show(next: Panel): void {
		if (next === 'repeat') {
			setGridInput(deskOnly() ? lastGrid.desk : lastGrid.other)
		} else {
			setPattern({ ...lastPattern, relink: false })
		}
		// Away from the selection, which the preview starts at.
		const box = actionsBox()
		const center = box
			? zoom.offset().x +
				((box.x0 + box.x1) / 2 / sheet().width) * zoom.size().width * zoom.scale()
			: 0
		setOpen({ panel: next, side: center > zoom.view().width / 2 ? 'left' : 'right' })
	}

	const grid = createMemo((): Grid | null => {
		const input = gridInput()
		const columns = whole(input.columns, 1, 100)
		const rows = whole(input.rows, 1, 100)
		const gapX = whole(input.gapX, 0, 10_000)
		const gapY = whole(input.gapY, 0, 10_000)
		return columns === null || rows === null || gapX === null || gapY === null
			? null
			: { columns, rows, gapX, gapY, left: input.left, up: input.up }
	})
	const repeatPlan = createMemo((): RepeatPlan | null => {
		const current = grid()
		return panel() === 'repeat' && current ? repeat.plan(current) : null
	})

	const numberPattern = createMemo((): Pattern | null => {
		const input = pattern()
		const first = whole(input.first, 0, 1_000_000)
		const digits = whole(input.digits, 1, 6)
		return first === null || digits === null
			? null
			: {
					prefix: input.prefix,
					first,
					digits,
					order: input.order,
					relink: input.relink,
				}
	})
	const numbered = createMemo((): NumberedSeat[] => {
		const current = numberPattern()
		return panel() === 'number' && current ? numbering.plan(current) : []
	})

	function arrangeRow(): JSX.Element {
		const count = createMemo(() => (multiple() ? arrange.units().length : 0))
		return (
			<Show when={count() > 1}>
				<div
					class="drawn-plan-card-actions drawn-plan-card-arrange"
					role="toolbar"
					aria-label={t('drawnPlan.arrange')}
				>
					<For each={ALIGN_BUTTONS}>
						{(entry: (typeof ALIGN_BUTTONS)[number]) => (
							<button
								type="button"
								class="drawn-plan-action"
								aria-label={t(entry.label)}
								title={t(entry.label)}
								onClick={() => arrange.align(entry.to)}
							>
								<Dynamic component={entry.icon} size={16} aria-hidden="true" />
							</button>
						)}
					</For>
					<For each={DISTRIBUTE_BUTTONS}>
						{(entry: (typeof DISTRIBUTE_BUTTONS)[number]) => (
							<button
								type="button"
								class="drawn-plan-action"
								aria-label={t(entry.label)}
								title={t(count() > 2 ? entry.label : 'drawnPlan.distributeNeeds')}
								disabled={count() < 3}
								onClick={() => arrange.distribute(entry.axis)}
							>
								<Dynamic component={entry.icon} size={16} aria-hidden="true" />
							</button>
						)}
					</For>
				</div>
			</Show>
		)
	}

	function actions(): JSX.Element {
		return (
			<>
				<Show when={repeat.items().length > 0}>
					<button
						type="button"
						class="drawn-plan-action"
						aria-label={t('drawnPlan.repeat')}
						title={t('drawnPlan.repeat')}
						onClick={() => show('repeat')}
					>
						<IconGridDots size={16} />
					</button>
				</Show>
				<Show when={numbering.seats().length > 1}>
					<button
						type="button"
						class="drawn-plan-action"
						aria-label={t('drawnPlan.numberDesks')}
						title={t('drawnPlan.numberDesks')}
						onClick={() => show('number')}
					>
						<IconListNumbers size={16} />
					</button>
				</Show>
			</>
		)
	}

	const field = (
		label: MessageKey,
		value: () => string,
		on_input: (next: string) => void,
		attributes: JSX.InputHTMLAttributes<HTMLInputElement>,
	): JSX.Element => (
		<label>
			<span>{t(label)}</span>
			<input
				{...attributes}
				class="drawn-plan-control"
				value={value()}
				onInput={(e: InputEvent & { currentTarget: HTMLInputElement }): void =>
					on_input(e.currentTarget.value)
				}
			/>
		</label>
	)

	const check = (
		label: MessageKey,
		checked: () => boolean,
		on_change: (next: boolean) => void,
		extra = '',
	): JSX.Element => (
		<label class={`drawn-plan-bulk-check ${extra}`}>
			<input
				type="checkbox"
				checked={checked()}
				onChange={(e: Event & { currentTarget: HTMLInputElement }): void =>
					on_change(e.currentTarget.checked)
				}
			/>
			<span>{t(label)}</span>
		</label>
	)

	function repeatForm(): JSX.Element {
		const set = (patch: Partial<GridInput>): void => {
			const next = { ...gridInput(), ...patch }
			setGridInput(next)
			lastGrid[deskOnly() ? 'desk' : 'other'] = next
		}
		const number = (min: number, max: number): JSX.InputHTMLAttributes<HTMLInputElement> => ({
			type: 'number',
			min,
			max,
			step: 1,
		})
		const problem = (): MessageKey | null => {
			const found = repeatPlan()?.problem
			if (!found) {
				return null
			}
			return found === 'sheet' ? 'drawnPlan.repeatOffSheet' : 'drawnPlan.repeatTooMany'
		}
		return (
			<form
				class="drawn-plan-bulk-form"
				onSubmit={(e: SubmitEvent) => {
					e.preventDefault()
					const current = grid()
					if (current) {
						// The new selection closes the panel.
						repeat.apply(current)
					}
				}}
			>
				<div class="floorplan-inspector">
					{field(
						'drawnPlan.columns',
						() => gridInput().columns,
						(columns) => set({ columns }),
						number(1, 100),
					)}
					{field(
						'drawnPlan.gapColumns',
						() => gridInput().gapX,
						(gapX) => set({ gapX }),
						number(0, 10_000),
					)}
					{field(
						'drawnPlan.rows',
						() => gridInput().rows,
						(rows) => set({ rows }),
						number(1, 100),
					)}
					{field(
						'drawnPlan.gapRows',
						() => gridInput().gapY,
						(gapY) => set({ gapY }),
						number(0, 10_000),
					)}
					{check(
						'drawnPlan.repeatLeft',
						() => gridInput().left,
						(left) => set({ left }),
					)}
					{check(
						'drawnPlan.repeatUp',
						() => gridInput().up,
						(up) => set({ up }),
					)}
				</div>
				<p class="drawn-plan-bulk-note">{t('drawnPlan.repeatHint')}</p>
				<InlineError message={problem() ? t(problem() as MessageKey) : null} />
				<div class="modal-actions">
					<button
						type="submit"
						disabled={!repeatPlan()?.offsets.length || problem() !== null}
					>
						{tp('drawnPlan.repeatAdd', repeatPlan()?.offsets.length ?? 0)}
					</button>
					<button type="button" onClick={close}>
						{t('common.cancel')}
					</button>
				</div>
			</form>
		)
	}

	function numberForm(): JSX.Element {
		const set = (patch: Partial<ReturnType<typeof pattern>>): void => {
			const next = { ...pattern(), ...patch }
			setPattern(next)
			const { relink: _, ...kept } = next
			lastPattern = kept
		}
		const linkable = (): number =>
			numbered().filter((row) => row.status === 'link' || row.status === 'create').length
		const skipped = (): number =>
			numberPattern() ? numbering.seats().length - numbered().length : 0
		const submit = async (): Promise<void> => {
			const current = numberPattern()
			if (!current || pending()) {
				return
			}
			setPending(true)
			// A failed creation shows in the editor's error line; the panel stays for a retry.
			const done = await numbering.apply(current)
			setPending(false)
			if (done) {
				close()
			}
		}
		return (
			<form
				class="drawn-plan-bulk-form"
				onSubmit={(e: SubmitEvent) => {
					e.preventDefault()
					void submit()
				}}
			>
				<div class="floorplan-inspector">
					{field(
						'drawnPlan.numberPrefix',
						() => pattern().prefix,
						(prefix) => set({ prefix }),
						{ type: 'text', maxLength: 40 },
					)}
					{field(
						'drawnPlan.numberFirst',
						() => pattern().first,
						(first) => set({ first }),
						{ type: 'number', min: 0 },
					)}
					{field(
						'drawnPlan.numberDigits',
						() => pattern().digits,
						(digits) => set({ digits }),
						{ type: 'number', min: 1, max: 6 },
					)}
					<label class="drawn-plan-bulk-wide">
						<span>{t('drawnPlan.numberOrder')}</span>
						<select
							class="drawn-plan-control"
							value={pattern().order}
							onChange={(e: Event & { currentTarget: HTMLSelectElement }) =>
								set({
									order: e.currentTarget.value === 'columns' ? 'columns' : 'rows',
								})
							}
						>
							<option value="rows">{t('drawnPlan.numberByRows')}</option>
							<option value="columns">{t('drawnPlan.numberByColumns')}</option>
						</select>
					</label>
					{check(
						'drawnPlan.numberRelink',
						() => pattern().relink,
						(relink) => set({ relink }),
						'drawn-plan-bulk-wide',
					)}
				</div>
				<Show when={skipped() > 0}>
					<p class="drawn-plan-bulk-note">{tp('drawnPlan.numberSkipped', skipped())}</p>
				</Show>
				<ol class="drawn-plan-bulk-list">
					<For each={numbered()}>
						{(row: NumberedSeat) => (
							<li data-status={row.status}>
								<span>{row.name}</span>
								<span>{t(STATUS_LABELS[row.status])}</span>
							</li>
						)}
					</For>
				</ol>
				<p class="drawn-plan-bulk-note">{t('drawnPlan.numberHint')}</p>
				<div class="modal-actions">
					<button
						type="submit"
						disabled={pending() || deps.data.linkLocations.loading || linkable() === 0}
					>
						{tp('drawnPlan.numberLink', linkable())}
					</button>
					<button type="button" onClick={close}>
						{t('common.cancel')}
					</button>
				</div>
			</form>
		)
	}

	function panelView(): JSX.Element {
		return (
			<Show when={open()} keyed>
				{(current: { panel: Panel; side: 'left' | 'right' }) => {
					const title = t(
						current.panel === 'repeat' ? 'drawnPlan.repeat' : 'drawnPlan.numberDesks',
					)
					return (
						<section
							ref={(element: HTMLElement) =>
								queueMicrotask(() => element.querySelector('input')?.select())
							}
							class="drawn-plan-card drawn-plan-bulk"
							classList={{ 'drawn-plan-bulk-left': current.side === 'left' }}
							role="dialog"
							aria-label={title}
							onPointerDown={(e: PointerEvent) => e.stopPropagation()}
							onKeyDown={(e: KeyboardEvent) => {
								if (e.key === 'Escape') {
									e.preventDefault()
									e.stopPropagation()
									close()
								}
							}}
						>
							<header class="drawn-plan-card-head">
								<span class="drawn-plan-card-icon">
									<Dynamic
										component={
											current.panel === 'repeat'
												? IconGridDots
												: IconListNumbers
										}
										size={16}
										aria-hidden="true"
									/>
								</span>
								<strong>{title}</strong>
							</header>
							<Switch>
								<Match when={current.panel === 'repeat'}>{repeatForm()}</Match>
								<Match when={current.panel === 'number'}>{numberForm()}</Match>
							</Switch>
						</section>
					)
				}}
			</Show>
		)
	}

	/** Height of the stage's labels: 12 px on screen, in cm. */
	const textSize = (): number => {
		const width = zoom.size().width * zoom.scale()
		return width > 0 ? (12 * sheet().width) / width : 0
	}

	function preview(): JSX.Element {
		return (
			<>
				<g
					class="drawn-plan-bulk-ghost"
					classList={{ 'drawn-plan-bulk-blocked': repeatPlan()?.problem !== null }}
				>
					<For each={repeatPlan()?.outlines ?? []}>
						{(outline: Point[]) => <polygon points={svgPoints(outline)} />}
					</For>
				</g>
				<For each={numbered()}>
					{(row: NumberedSeat) => (
						<text
							class="drawn-plan-bulk-label"
							data-status={row.status}
							x={row.seat.at[0]}
							y={row.seat.at[1]}
							font-size={String(textSize())}
						>
							{row.name}
						</text>
					)}
				</For>
			</>
		)
	}

	return { panel, close, arrangeRow, actions, panelView, preview }
}
