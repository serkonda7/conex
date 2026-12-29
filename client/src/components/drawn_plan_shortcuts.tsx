/**
 * The keyboard and mouse shortcuts of the floor plan view and editor, grouped,
 * in a dialog a keyboard button and the `?` key open. Mouse gestures show as
 * a mouse with the pressed button marked.
 */
import { IconArrowsMove, IconArrowsVertical } from '@tabler/icons-solidjs'
import { For, type JSX, Show } from 'solid-js'
import { type MessageKey, t } from '../i18n'
import { Modal } from './modal'

/** Key or gesture names that differ by language; any other token shows as written. */
type NamedKey =
	| 'ctrl'
	| 'shift'
	| 'alt'
	| 'enter'
	| 'del'
	| 'backspace'
	| 'arrows'
	| 'digits'
	| 'click'
	| 'doubleClick'
	| 'drag'
	| 'dragEmpty'
	| 'rightDrag'
	| 'middleDrag'
	| 'scroll'

const NAMED_KEYS: Record<NamedKey, MessageKey> = {
	ctrl: 'drawnPlan.keyCtrl',
	shift: 'drawnPlan.keyShift',
	alt: 'drawnPlan.keyAlt',
	enter: 'drawnPlan.keyEnter',
	del: 'drawnPlan.keyDelete',
	backspace: 'drawnPlan.keyBackspace',
	arrows: 'drawnPlan.keyArrows',
	digits: 'drawnPlan.keyDigits',
	click: 'drawnPlan.keyClick',
	doubleClick: 'drawnPlan.keyDoubleClick',
	drag: 'drawnPlan.keyDrag',
	dragEmpty: 'drawnPlan.keyDragEmpty',
	rightDrag: 'drawnPlan.keyRightDrag',
	middleDrag: 'drawnPlan.keyMiddleDrag',
	scroll: 'drawnPlan.keyScroll',
}

/** One key or gesture of a combination: a named one, or a letter or digit as written. */
type KeyToken = NamedKey | (string & {})

/** One shortcut: its alternative combinations, each pressed together. */
export interface Shortcut {
	keys: KeyToken[][]
	label: MessageKey
}

export interface ShortcutGroup {
	title: MessageKey
	shortcuts: Shortcut[]
}

/** The shortcuts besides the tool keys, which the editor adds from its tool lists. */
export const EDITOR_SHORTCUTS: ShortcutGroup[] = [
	{
		title: 'common.edit',
		shortcuts: [
			{ keys: [['ctrl', 'S']], label: 'common.save' },
			{ keys: [['ctrl', 'Z']], label: 'drawnPlan.shortcutUndo' },
			{
				keys: [
					['ctrl', 'shift', 'Z'],
					['ctrl', 'Y'],
				],
				label: 'drawnPlan.shortcutRedo',
			},
			{ keys: [['ctrl', 'D']], label: 'drawnPlan.shortcutDuplicate' },
			{ keys: [['del'], ['backspace']], label: 'common.delete' },
			{ keys: [['R']], label: 'drawnPlan.rotate' },
			{ keys: [['arrows']], label: 'drawnPlan.shortcutMove' },
			{ keys: [['shift', 'arrows']], label: 'drawnPlan.shortcutMoveMeter' },
			{ keys: [['V']], label: 'drawnPlan.shortcutDrop' },
		],
	},
	{
		title: 'drawnPlan.shortcutsSelect',
		shortcuts: [
			{ keys: [['dragEmpty']], label: 'drawnPlan.shortcutMarquee' },
			{ keys: [['ctrl', 'dragEmpty']], label: 'drawnPlan.shortcutMarqueeAll' },
			{ keys: [['shift', 'click']], label: 'drawnPlan.shortcutToggle' },
			{ keys: [['shift', 'dragEmpty']], label: 'drawnPlan.shortcutMarqueeAdd' },
		],
	},
	{
		title: 'drawnPlan.shortcutsDraw',
		shortcuts: [
			{ keys: [['shift']], label: 'drawnPlan.shortcutFreeAngle' },
			{ keys: [['alt']], label: 'drawnPlan.shortcutNoSnap' },
			{ keys: [['digits', 'enter']], label: 'drawnPlan.shortcutLength' },
			{ keys: [['enter'], ['doubleClick']], label: 'drawnPlan.shortcutFinish' },
			{ keys: [['V']], label: 'common.cancel' },
		],
	},
	{
		title: 'drawnPlan.shortcutsView',
		shortcuts: [
			{ keys: [['W', 'A', 'S', 'D'], ['middleDrag']], label: 'drawnPlan.shortcutPan' },
			{ keys: [['scroll']], label: 'drawnPlan.shortcutZoom' },
		],
	},
]

/** The shortcuts of the plan view in 2D. */
export const PLAN_SHORTCUTS: ShortcutGroup = {
	title: 'drawnPlan.modePlan',
	shortcuts: [
		{
			keys: [['W', 'A', 'S', 'D'], ['drag'], ['middleDrag']],
			label: 'drawnPlan.shortcutPanZoomed',
		},
		{ keys: [['scroll']], label: 'drawnPlan.shortcutZoom' },
		{ keys: [['/']], label: 'drawnPlan.shortcutSearch' },
	],
}

/** The shortcuts of the plan view in 3D. */
export const VIEW_3D_SHORTCUTS: ShortcutGroup = {
	title: 'drawnPlan.view3d',
	shortcuts: [
		{ keys: [['drag'], ['←', '→']], label: 'drawnPlan.shortcutRotate' },
		{ keys: [['↑', '↓']], label: 'drawnPlan.shortcutTilt' },
		{
			keys: [['W', 'A', 'S', 'D'], ['rightDrag']],
			label: 'drawnPlan.shortcutPan',
		},
		{
			keys: [['scroll'], ['Q', 'E'], ['+', '-']],
			label: 'drawnPlan.shortcutZoom',
		},
		{ keys: [['/']], label: 'drawnPlan.shortcutSearch' },
	],
}

/** The shortcuts of the 3D view while walking. */
export const WALK_SHORTCUTS: ShortcutGroup = {
	title: 'drawnPlan.walk',
	shortcuts: [
		{
			keys: [
				['W', 'A', 'S', 'D'],
				['↑', '↓'],
			],
			label: 'drawnPlan.shortcutWalk',
		},
		{ keys: [['shift']], label: 'drawnPlan.shortcutRun' },
		{ keys: [['←', '→']], label: 'drawnPlan.shortcutRotate' },
		{ keys: [['click']], label: 'drawnPlan.shortcutLook' },
		{ keys: [['Esc']], label: 'drawnPlan.shortcutLeaveWalk' },
	],
}

type MouseButton = 'left' | 'right' | 'middle'

/** How a gesture shows: the button pressed and what it does with it. */
const GESTURES: Partial<
	Record<KeyToken, { button: MouseButton; action: 'click' | 'double' | 'drag' | 'scroll' }>
> = {
	click: { button: 'left', action: 'click' },
	doubleClick: { button: 'left', action: 'double' },
	drag: { button: 'left', action: 'drag' },
	dragEmpty: { button: 'left', action: 'drag' },
	rightDrag: { button: 'right', action: 'drag' },
	middleDrag: { button: 'middle', action: 'drag' },
	scroll: { button: 'middle', action: 'scroll' },
}

function keyText(token: KeyToken): string {
	return token in NAMED_KEYS ? t(NAMED_KEYS[token as NamedKey]) : token
}

/** A mouse, the pressed button filled (the wheel drawn only when it is the one). */
function MouseGlyph(props: { button: MouseButton }): JSX.Element {
	return (
		<svg class="drawn-plan-mouse" viewBox="0 0 24 32" aria-hidden="true">
			<Show when={props.button === 'left'}>
				<path class="drawn-plan-mouse-pressed" d="M12 2 A10 10 0 0 0 2 12 V16 H12 Z" />
			</Show>
			<Show when={props.button === 'right'}>
				<path class="drawn-plan-mouse-pressed" d="M12 2 A10 10 0 0 1 22 12 V16 H12 Z" />
			</Show>
			<rect class="drawn-plan-mouse-body" x="2" y="2" width="20" height="28" rx="10" />
			<path class="drawn-plan-mouse-body" d="M2 16 H22 M12 2 V16" />
			<Show when={props.button === 'middle'}>
				<rect
					class="drawn-plan-mouse-wheel"
					x="8.5"
					y="4.5"
					width="7"
					height="10"
					rx="3.5"
				/>
			</Show>
		</svg>
	)
}

/** A key as a key cap, a gesture as a mouse; both named in the tooltip. */
function Token(props: { token: KeyToken }): JSX.Element {
	const gesture = GESTURES[props.token]
	if (!gesture) {
		return <kbd class="drawn-plan-key">{keyText(props.token)}</kbd>
	}
	return (
		<span
			class="drawn-plan-gesture"
			role="img"
			aria-label={keyText(props.token)}
			title={keyText(props.token)}
		>
			<MouseGlyph button={gesture.button} />
			<Show when={gesture.action === 'drag'}>
				<IconArrowsMove size={14} aria-hidden="true" />
			</Show>
			<Show when={gesture.action === 'scroll'}>
				<IconArrowsVertical size={14} aria-hidden="true" />
			</Show>
			<Show when={gesture.action === 'double'}>
				<span aria-hidden="true">2×</span>
			</Show>
		</span>
	)
}

/** One combination: W A S D side by side, anything else joined by `+`. */
function Combo(props: { keys: KeyToken[] }): JSX.Element {
	const together = (): boolean => props.keys.every((key: KeyToken) => key.length === 1)
	return (
		<span class="drawn-plan-shortcut-combo">
			<For each={props.keys}>
				{(key: KeyToken, index: () => number) => (
					<>
						{index() > 0 && !together() ? <span>+</span> : null}
						<Token token={key} />
					</>
				)}
			</For>
		</span>
	)
}

export function ShortcutsDialog(props: {
	groups: ShortcutGroup[]
	on_close: () => void
}): JSX.Element {
	return (
		<Modal
			title={t('drawnPlan.shortcuts')}
			class={
				props.groups.length === 1
					? 'drawn-plan-shortcuts drawn-plan-shortcuts-single'
					: 'drawn-plan-shortcuts'
			}
			on_close={props.on_close}
		>
			<div class="drawn-plan-shortcut-groups">
				<For each={props.groups}>
					{(group: ShortcutGroup) => (
						<section>
							<h3>{t(group.title)}</h3>
							<dl>
								<For each={group.shortcuts}>
									{(shortcut: Shortcut) => (
										<div class="drawn-plan-shortcut">
											<dt>{t(shortcut.label)}</dt>
											<dd>
												<For each={shortcut.keys}>
													{(keys: KeyToken[], index: () => number) => (
														<>
															{index() > 0 ? (
																<span class="drawn-plan-shortcut-or">
																	/
																</span>
															) : null}
															<Combo keys={keys} />
														</>
													)}
												</For>
											</dd>
										</div>
									)}
								</For>
							</dl>
						</section>
					)}
				</For>
			</div>
		</Modal>
	)
}
