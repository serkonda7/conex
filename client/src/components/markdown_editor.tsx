/**
 * Markdown textarea with a formatting toolbar and a preview. Lists continue
 * on Enter, spreadsheet cells paste as a table. Fill-in fields `[[…]]` are
 * selected as a whole on click, so typing replaces them; Tab then goes on to
 * the next one in the text.
 */
import { SegmentedControl, type SegmentedControlOption } from '@serkonda7/solid-components'
import {
	IconBold,
	IconBraces,
	IconForms,
	IconH3,
	IconItalic,
	IconLink,
	IconList,
	IconListNumbers,
	IconTable,
} from '@tabler/icons-solidjs'
import { type Component, createSignal, For, type JSX, Show } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import { t } from '../i18n'
import { useDismiss } from '../lib/dismiss'
import {
	continueList,
	insertParagraph,
	insertText,
	type LineStyle,
	markdownTable,
	openFieldRanges,
	pastedList,
	pastedTable,
	type TextEdit,
	type TextRange,
	toggleLines,
	toggleWrap,
} from '../lib/markdown_edit'
import { Markdown } from './markdown'

/** What a page can do with a mounted editor. */
export interface MarkdownEditorControl {
	focus: () => void
	/** Selects the first fill-in field, or the next one `afterSelection`; false when there is none. */
	selectOpenField: (afterSelection?: boolean) => boolean
}

type View = 'write' | 'preview'
type Placeholder = { name: string; hint: string }

interface Tool {
	icon: Component<{ size?: number }>
	label: string
	run: () => boolean
}

/** Replaces text so that the browser's undo covers it. */
function applyEdit(el: HTMLTextAreaElement, edit: TextEdit): void {
	el.focus()
	el.setSelectionRange(edit.from, edit.to)
	const done =
		edit.text === ''
			? edit.from === edit.to || document.execCommand('delete')
			: document.execCommand('insertText', false, edit.text)
	if (!done) {
		el.setRangeText(edit.text, edit.from, edit.to, 'end')
		el.dispatchEvent(new InputEvent('input', { bubbles: true }))
	}
	el.setSelectionRange(edit.selectFrom, edit.selectTo)
}

/** Toolbar button that lists the placeholders and inserts the picked one. */
function PlaceholderMenu(props: {
	placeholders: readonly Placeholder[]
	onPick: (name: string) => void
}): JSX.Element {
	const [open, setOpen] = createSignal(false)
	let root: HTMLDivElement | undefined
	let toggle: HTMLButtonElement | undefined
	useDismiss(
		() => root,
		() => setOpen(false),
	)
	function handleKey(e: KeyboardEvent): void {
		if (!open()) {
			return
		}
		if (e.key === 'Escape') {
			e.preventDefault()
			e.stopPropagation()
			setOpen(false)
			toggle?.focus()
		} else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault()
			const items = [
				...(root?.querySelectorAll<HTMLElement>('.markdown-editor-menu button') ?? []),
			]
			const at = items.indexOf(document.activeElement as HTMLElement)
			const next = e.key === 'ArrowDown' ? at + 1 : at <= 0 ? items.length - 1 : at - 1
			items[next % items.length]?.focus()
		}
	}
	function handleFocusOut(e: FocusEvent): void {
		if (e.relatedTarget instanceof Node && !root?.contains(e.relatedTarget)) {
			setOpen(false)
		}
	}
	return (
		<div class="row-menu-wrap" ref={root}>
			<button
				type="button"
				class="icon-btn"
				ref={toggle}
				data-tool
				aria-label={t('markdownEditor.placeholder')}
				title={t('markdownEditor.placeholder')}
				aria-haspopup="menu"
				aria-expanded={open()}
				onClick={() => setOpen(!open())}
				onKeyDown={handleKey}
				onFocusOut={handleFocusOut}
			>
				<IconBraces size={16} aria-hidden="true" />
			</button>
			<Show when={open()}>
				<div
					class="markdown-editor-menu"
					role="menu"
					tabIndex={-1}
					onKeyDown={handleKey}
					onFocusOut={handleFocusOut}
				>
					<For each={props.placeholders}>
						{(placeholder: Placeholder) => (
							<button
								type="button"
								class="row-menu-item"
								role="menuitem"
								tabIndex={-1}
								onClick={() => {
									setOpen(false)
									props.onPick(placeholder.name)
								}}
							>
								<span>{placeholder.hint}</span>
								<code>{`{{${placeholder.name}}}`}</code>
							</button>
						)}
					</For>
				</div>
			</Show>
		</div>
	)
}

export function MarkdownEditor(props: {
	id: string
	value: string
	onInput: (value: string) => void
	rows?: number
	maxLength?: number
	placeholder?: string
	/** Id of the element that names the textarea, when no `<label for>` does. */
	labelledBy?: string
	/** Offers these `{{…}}` placeholders and fill-in fields (document texts). */
	placeholders?: readonly Placeholder[]
	/** The text as the preview shows it, e.g. with placeholders filled in. */
	previewText?: (value: string) => string
	/** Ctrl+S / Cmd+S in the text. */
	onSave?: () => void
	control?: (control: MarkdownEditorControl) => void
}): JSX.Element {
	const [view, setView] = createSignal<View>('write')
	let area: HTMLTextAreaElement | undefined
	let toolbar: HTMLDivElement | undefined
	/** Field the last click selected: a second click places the caret in it. */
	let clicked: number | null = null
	const documentText = (): boolean => props.placeholders !== undefined

	function edit(change: (value: string, from: number, to: number) => TextEdit | null): boolean {
		if (!area) {
			return false
		}
		const next = change(area.value, area.selectionStart, area.selectionEnd)
		if (next) {
			applyEdit(area, next)
		}
		return next !== null
	}

	function select(range: TextRange): void {
		setView('write')
		if (!area) {
			return
		}
		// Browsers scroll to the selection only as the textarea gets focus.
		area.blur()
		area.setSelectionRange(range.from, range.to)
		area.focus()
	}

	function selectOpenField(afterSelection = false): boolean {
		if (!area) {
			return false
		}
		const from = afterSelection ? area.selectionEnd : 0
		const range = openFieldRanges(area.value).find((field) => field.from >= from)
		if (range) {
			select(range)
		}
		return range !== undefined
	}

	props.control?.({
		focus: () => {
			setView('write')
			area?.focus()
		},
		selectOpenField,
	})

	const bold = (): boolean => edit((v, from, to) => toggleWrap(v, from, to, '**'))
	const italic = (): boolean => edit((v, from, to) => toggleWrap(v, from, to, '*'))
	const link = (): boolean =>
		edit((v, from, to) => {
			const label = v.slice(from, to)
			const url = 'https://'
			// Selects what is still to be typed: the address.
			const start = from + label.length + 3
			return {
				from,
				to,
				text: `[${label}](${url})`,
				selectFrom: label === '' ? from + 1 : start,
				selectTo: label === '' ? from + 1 : start + url.length,
			}
		})
	const table = (): boolean =>
		edit((v, from, to) =>
			insertParagraph(
				v,
				from,
				to,
				markdownTable([
					[
						t('markdownEditor.column', { number: 1 }),
						t('markdownEditor.column', { number: 2 }),
					],
					['', ''],
				]),
			),
		)
	const openField = (): boolean =>
		edit((v, from, to) => {
			const name = v
				.slice(from, to)
				.replace(/[[\]\n]/g, ' ')
				.trim()
			const text = name || t('markdownEditor.openFieldName')
			return {
				from,
				to,
				text: `[[${text}]]`,
				selectFrom: from + 2,
				selectTo: from + 2 + text.length,
			}
		})

	const lines = (style: LineStyle) => (): boolean =>
		edit((v, from, to) => toggleLines(v, from, to, style))

	const tools = (): Tool[] => [
		{ icon: IconBold, label: t('markdownEditor.bold'), run: bold },
		{ icon: IconItalic, label: t('markdownEditor.italic'), run: italic },
		{
			icon: IconH3,
			label: t('markdownEditor.heading'),
			run: lines('heading'),
		},
		{
			icon: IconList,
			label: t('markdownEditor.bullets'),
			run: lines('bullets'),
		},
		{
			icon: IconListNumbers,
			label: t('markdownEditor.numbers'),
			run: lines('numbers'),
		},
		{ icon: IconTable, label: t('markdownEditor.table'), run: table },
		{ icon: IconLink, label: t('markdownEditor.link'), run: link },
		...(documentText()
			? [{ icon: IconForms, label: t('markdownEditor.openField'), run: openField }]
			: []),
	]

	/** One tab stop for the toolbar; the arrow keys move within it. */
	const toolButtons = (): HTMLButtonElement[] => [
		...(toolbar?.querySelectorAll<HTMLButtonElement>('button[data-tool]') ?? []),
	]
	function setTabStop(current: Element | null): void {
		const buttons = toolButtons()
		const stop = buttons.find((button) => button === current) ?? buttons[0]
		for (const button of buttons) {
			button.tabIndex = button === stop ? 0 : -1
		}
	}
	function handleToolbarKey(e: KeyboardEvent): void {
		const buttons = toolButtons()
		const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
		if (at === -1 || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) {
			return
		}
		e.preventDefault()
		const by = e.key === 'ArrowRight' ? 1 : -1
		buttons[(at + by + buttons.length) % buttons.length]?.focus()
	}

	function handleKey(e: KeyboardEvent & { currentTarget: HTMLTextAreaElement }): void {
		if (e.isComposing) {
			return
		}
		const { selectionStart: from, selectionEnd: to, value } = e.currentTarget
		if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
			const key = e.key.toLowerCase()
			const run = { b: bold, i: italic, k: link, s: props.onSave }[key]
			if (run) {
				e.preventDefault()
				run()
			}
			return
		}
		if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {
			return
		}
		if (e.key === 'Enter' && from === to) {
			if (edit((v, caret) => continueList(v, caret))) {
				e.preventDefault()
			}
			return
		}
		// Only from a selected field, so Tab otherwise leaves the text as usual.
		const onField = openFieldRanges(value).some((f) => f.from === from && f.to === to)
		if (e.key === 'Tab' && onField && selectOpenField(true)) {
			e.preventDefault()
		}
	}

	function handleClick(e: MouseEvent & { currentTarget: HTMLTextAreaElement }): void {
		const { selectionStart: from, selectionEnd: to, value } = e.currentTarget
		const field =
			from === to
				? openFieldRanges(value).find((f) => f.from < from && from < f.to)
				: undefined
		if (field && clicked !== field.from) {
			e.currentTarget.setSelectionRange(field.from, field.to)
			clicked = field.from
		} else {
			clicked = null
		}
	}

	function handlePaste(e: ClipboardEvent): void {
		const text = e.clipboardData?.getData('text/plain') ?? ''
		const asTable = pastedTable(text)
		const asList = asTable === null ? pastedList(text) : null
		if (asTable !== null) {
			e.preventDefault()
			edit((v, from, to) => insertParagraph(v, from, to, asTable))
		} else if (asList !== null) {
			e.preventDefault()
			edit((_, from, to) => insertText(from, to, asList))
		}
	}

	const views = (): SegmentedControlOption<View>[] => [
		{ value: 'write', label: t('markdownEditor.write') },
		{ value: 'preview', label: t('markdownEditor.preview') },
	]

	return (
		<div class="markdown-editor">
			<div class="markdown-editor-bar">
				<div
					class="markdown-editor-tools"
					classList={{ 'markdown-editor-tools-off': view() === 'preview' }}
					role="toolbar"
					aria-label={t('markdownEditor.toolbar')}
					aria-controls={props.id}
					ref={(el: HTMLDivElement) => {
						toolbar = el
						queueMicrotask(() => setTabStop(null))
					}}
					onKeyDown={handleToolbarKey}
					onFocusIn={(e: FocusEvent) => {
						if (
							e.target instanceof HTMLElement &&
							e.target.dataset.tool !== undefined
						) {
							setTabStop(e.target)
						}
					}}
				>
					<For each={tools()}>
						{(tool: Tool) => (
							<button
								type="button"
								class="icon-btn"
								data-tool
								aria-label={tool.label}
								title={tool.label}
								onClick={() => tool.run()}
							>
								<Dynamic component={tool.icon} size={16} />
							</button>
						)}
					</For>
					<Show when={props.placeholders}>
						{(placeholders: () => readonly Placeholder[]) => (
							<PlaceholderMenu
								placeholders={placeholders()}
								onPick={(name: string) =>
									edit((_, from, to) => insertText(from, to, `{{${name}}}`))
								}
							/>
						)}
					</Show>
				</div>
				<SegmentedControl
					ariaLabel={t('markdownEditor.view')}
					value={view()}
					options={views()}
					onChange={setView}
				/>
			</div>
			<textarea
				id={props.id}
				ref={area}
				hidden={view() === 'preview'}
				rows={props.rows ?? 6}
				maxLength={props.maxLength}
				placeholder={props.placeholder}
				aria-labelledby={props.labelledBy}
				value={props.value}
				onInput={(e: InputEvent & { currentTarget: HTMLTextAreaElement }) => {
					clicked = null
					props.onInput(e.currentTarget.value)
				}}
				onKeyDown={handleKey}
				onClick={handleClick}
				onPaste={handlePaste}
			/>
			<Show when={view() === 'preview'}>
				<div class="markdown-editor-preview">
					<Markdown
						text={props.previewText?.(props.value) ?? props.value}
						openFields={documentText()}
						fallback={<p class="field-hint">{t('markdownEditor.empty')}</p>}
					/>
				</div>
			</Show>
		</div>
	)
}
