/**
 * Page tour of a FilterTable list (sorting, columns, saved layouts, filters,
 * saved filters), started from the account settings on the device list as
 * the example. Targets are the table's own controls, so the page needs no
 * markup for it.
 */
import { setTourExpanded, tourNavGroups } from '../app/sidebar'
import { runTour, type TourStep } from '../app/tour'
import { t } from '../i18n'
import { navigate } from '../lib/router'

/** How long to wait for the list to render before giving up. */
const READY_TIMEOUT_MS = 10_000

/** Resolves once `selector` matches, or with false after the timeout. */
function whenPresent(selector: string): Promise<boolean> {
	return new Promise((resolve) => {
		if (document.querySelector(selector)) {
			resolve(true)
			return
		}
		const observer = new MutationObserver(() => {
			if (document.querySelector(selector)) {
				finish(true)
			}
		})
		const timer = setTimeout(() => finish(false), READY_TIMEOUT_MS)
		function finish(found: boolean): void {
			observer.disconnect()
			clearTimeout(timer)
			resolve(found)
		}
		observer.observe(document.body, { childList: true, subtree: true })
	})
}

/** Opens the device list and starts the list tour once its table rendered. */
export function startListTour(): void {
	navigate('/devices')
	void whenPresent('.app-content .data-table-sort').then((found) => {
		if (found) {
			runTour(listTourSteps)
		}
	})
}

function first(selector: string): () => Element | null {
	return () => document.querySelector(`.app-content ${selector}`)
}

/** Opens the column panel of the Columns button; the returned function closes it. */
function openColumns(): (() => void) | undefined {
	const button = columnsButton()
	if (!(button instanceof HTMLElement)) {
		return undefined
	}
	if (button.getAttribute('aria-expanded') !== 'true') {
		button.click()
	}
	return () => {
		if (button.isConnected && button.getAttribute('aria-expanded') === 'true') {
			button.click()
		}
	}
}

const columnsButton = first('.data-table-customizer-button:not(.data-table-layout-trigger)')

/** Steps of the list tour, in display order. */
export function listTourSteps(): TourStep[] {
	const savedFilters = first('.filter-table-saved')
	const customization = tourNavGroups().find((g) => g.key === 'app.navGroup.customization')
	const steps: TourStep[] = [
		{
			title: t('tour.list.title'),
			body: t('tour.list.body'),
		},
		{
			title: t('tour.list.sort.title'),
			body: t('tour.list.sort.body'),
			target: () => first('.data-table-sort')()?.closest('th') ?? null,
		},
		{
			title: t('table.columns'),
			body: t('tour.list.columns.body'),
			target: columnsButton,
			also: first('.data-table-customizer-panel'),
			enter: openColumns,
		},
		{
			title: t('table.savedLayouts'),
			body: t('tour.list.layouts.body', { columns: t('table.columns') }),
			target: first('.data-table-layout-trigger'),
		},
		{
			title: t('table.filters'),
			body: t('tour.list.filters.body'),
			target: first('.filter-table-tab:nth-child(2)'),
		},
		{
			title: t('table.savedFilters'),
			body: t('tour.list.savedFilters.body', { save: t('common.save') }),
			// The picker shows once a filter was saved; until then the bar it joins.
			target: () => savedFilters() ?? first('.filter-table-toolbar')(),
		},
	]
	if (customization) {
		steps.push({
			title: customization.label,
			body: customization.description,
			target: customization.element,
			placement: 'right',
			enter: () => {
				setTourExpanded(true)
				return () => setTourExpanded(false)
			},
		})
	}
	return steps
}
