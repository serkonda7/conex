/**
 * Main navigation: routed sections in labeled groups (NetBox-style, with
 * quick add/import buttons for writers), on the solid-components `NavSidebar`.
 * The whole sidebar collapses to an icon rail (persisted to localStorage);
 * its toggle sits in the top bar's corner cell above it. Each group folds
 * away under its label (also persisted); the rail always shows every group.
 * Hovering the rail expands it over the page until the pointer leaves.
 * Version, commit and build date sit below the nav (hover on the rail).
 */
import {
	Modal,
	NavSidebar,
	type NavSidebarAction,
	type NavSidebarGroup,
	type NavSidebarItem,
	NavSidebarToggle,
} from '@serkonda7/solid-components'
import { IconDownload, IconPlus } from '@tabler/icons-solidjs'
import { createSignal, type JSX } from 'solid-js'
import { type MessageKey, t } from '../i18n'
import { goTo, path } from '../lib/router'
import { readStored, writeStored } from '../lib/storage'
import { formatTime } from '../lib/time'
import { canAddInSection, canOpenSection, routeSection, SECTIONS, type Section } from './routes'

const COLLAPSED_KEY = 'conex:sidebar-collapsed'

/** Folded group labels (message keys), stored as a JSON array. */
const FOLDED_GROUPS_KEY = 'conex:sidebar-collapsed-groups'

const [collapsed, setCollapsedSignal] = createSignal(readStored(COLLAPSED_KEY) === '1')

function setCollapsed(next: boolean): void {
	setCollapsedSignal(next)
	writeStored(COLLAPSED_KEY, next ? '1' : '0')
}

/** While the guided tour runs, the sidebar shows full width with every group unfolded (not persisted). */
const [tourExpanded, setTourExpandedSignal] = createSignal(false)

export function setTourExpanded(on: boolean): void {
	setTourExpandedSignal(on)
}

interface NavGroup {
	label: MessageKey
	/** What the group holds, shown by the guided tour. */
	tour: MessageKey
	paths: readonly string[]
}

/** Sidebar groups in display order, listing section paths. Group lists are
 * tabs of their parent page, so only the parents appear here. */
const NAV_GROUPS: readonly NavGroup[] = [
	{
		label: 'app.navGroup.organization',
		tour: 'tour.nav.organization',
		paths: ['employees', 'sites', 'locations'],
	},
	{
		label: 'entity.device.other',
		tour: 'tour.nav.devices',
		paths: ['racks', 'devices', 'clusters', 'outlets', 'wireless-networks'],
	},
	{
		label: 'app.navGroup.catalog',
		tour: 'tour.nav.catalog',
		paths: ['manufacturers', 'device-types', 'device-roles', 'rack-types', 'managed-bundles'],
	},
	{
		label: 'app.navGroup.reports',
		tour: 'tour.nav.reports',
		paths: ['document-templates', 'billing'],
	},
	{
		label: 'app.navGroup.customization',
		tour: 'tour.nav.customization',
		paths: ['saved-filters', 'saved-layouts'],
	},
	{
		label: 'app.navGroup.integrations',
		tour: 'tour.nav.integrations',
		paths: ['integrations'],
	},
	{
		label: 'app.navGroup.administration',
		tour: 'tour.nav.administration',
		paths: ['users', 'global-settings', 'audit-log', 'changelog', 'health'],
	},
]

/** Routes without a nav entry mapped to the entry they highlight. */
const NAV_PARENT: Record<string, string> = {
	// The dashboard redirects to the home tenant page, so that page is "the dashboard".
	tenants: 'dashboard',
	'site-groups': 'sites',
	'service-levels': 'managed-bundles',
	priorities: 'managed-bundles',
	roles: 'users',
	'devices/vm': 'devices',
	'integrations/connections': 'integrations',
	'integrations/terra': 'integrations',
	'integrations/calendar-sync': 'integrations',
}

/** Sections shown in a sidebar group: routed lists with an icon. */
function navSections(paths: readonly string[]): Section[] {
	return paths
		.map((p) => SECTIONS.find((section) => section.path === p))
		.filter(
			(section): section is Section =>
				section !== undefined &&
				section.icon !== undefined &&
				section.list !== undefined &&
				section.hideInNav !== true &&
				canOpenSection(section),
		)
}

/** Whether `section` is the current route's nav entry. */
function isActive(section: Section): boolean {
	const current = routeSection(path())
	if (!current) {
		return false
	}
	if (current === section) {
		return true
	}
	// Group lists live as tabs of their parent page but keep their own
	// route: highlight the parent nav entry while on them.
	return NAV_PARENT[current.path] === section.path
}

/** Add (a disabled placeholder until the section has a form) and import shortcuts. */
function navActions(section: Section, label: string): NavSidebarAction[] {
	if (!canAddInSection(section)) {
		return []
	}
	const href = `/${section.path}`
	const actions: NavSidebarAction[] = []
	if (section.hideAddInNav !== true) {
		actions.push(
			section.add
				? { label: t('app.navAdd', { label }), icon: IconPlus, href: `${href}/add` }
				: { label: t('app.navAddSoon', { label }), icon: IconPlus },
		)
	}
	if (section.import) {
		actions.push({
			label: t('app.navImport', { label }),
			icon: IconDownload,
			href: `${href}/import`,
		})
	}
	return actions
}

/** `active` is a getter, so a route change updates it without rebuilding the items. */
function navItem(section: Section): NavSidebarItem {
	const label = section.navLabel?.() ?? section.noun(2)
	return {
		href: `/${section.path}`,
		label,
		icon: section.icon,
		get active(): boolean {
			return isActive(section)
		},
		actions: navActions(section, label),
	}
}

/** The dashboard on top without a heading, then the labeled groups. */
function navGroups(): NavSidebarGroup[] {
	const dashboard = SECTIONS.find((section) => section.path === 'dashboard')
	return [
		{ items: dashboard ? [navItem(dashboard)] : [] },
		...NAV_GROUPS.map((group) => ({
			id: group.label,
			label: t(group.label),
			items: navSections(group.paths).map(navItem),
		})),
	]
}

/** A sidebar group as the guided tour presents it. */
export interface TourNavGroup {
	label: string
	description: string
	/** The group's label key, to pick out a group. */
	key: MessageKey
	/** The group's element in the rendered sidebar; null when not shown (mobile drawer closed). */
	element: () => Element | null
}

/**
 * The labeled sidebar groups the signed-in user sees, for the guided tour.
 * `NavSidebar` leaves out groups without items, so a group's element is
 * found by its position among the non-empty ones.
 */
export function tourNavGroups(): TourNavGroup[] {
	const rendered = navGroups().filter((group) => group.items.length > 0)
	const out: TourNavGroup[] = []
	for (const group of NAV_GROUPS) {
		const sections = navSections(group.paths)
		if (sections.length === 0) {
			continue
		}
		const index = rendered.findIndex((g) => g.id === group.label)
		out.push({
			key: group.label,
			label: t(group.label),
			description: t(group.tour),
			element: () =>
				document.querySelectorAll('.app-sidebar .nav-sidebar-group').item(index) ?? null,
		})
	}
	return out
}

/** The dashboard's sidebar link; null when not shown. */
export function tourDashboardElement(): Element | null {
	return document.querySelector('.app-sidebar a.nav-sidebar-link[href="/dashboard"]')
}

/** Version (with commit when known) and build date of the client bundle. */
function buildInfo(): string {
	return t('app.buildInfo', {
		version: __APP_COMMIT__ ? `${__APP_VERSION__} · ${__APP_COMMIT__}` : __APP_VERSION__,
		date: formatTime(__BUILD_TIME__),
	})
}

interface SidebarProps {
	mobile?: boolean
	onClose?: () => void
}

export function Sidebar(props: SidebarProps): JSX.Element {
	const isCollapsed = (): boolean => !props.mobile && collapsed() && !tourExpanded()
	return (
		<NavSidebar
			class="app-sidebar"
			ariaLabel={t('app.mainNavigation')}
			groups={navGroups()}
			collapsed={isCollapsed()}
			expandOnHover
			storageKey={FOLDED_GROUPS_KEY}
			foldedGroups={tourExpanded() ? [] : undefined}
			onNavigate={(e: MouseEvent, href: string): void => {
				goTo(e, href, { sameTab: true })
				props.onClose?.()
			}}
			footer={
				// Both render; CSS shows the short one on the rail, the full one
				// when expanded, also while the rail is expanded on hover.
				<>
					<span class="app-build-version" title={buildInfo()}>
						{__APP_VERSION__}
					</span>
					<span class="app-build-info">{buildInfo()}</span>
				</>
			}
		/>
	)
}

/**
 * Top-left corner cell of the top bar, as wide as the sidebar below it: the
 * brand (`children`) and the round collapse toggle on its right edge, in line
 * with the sidebar's edge; collapsed, the brand's name is hidden (CSS).
 */
export function SidebarCorner(props: { children: JSX.Element }): JSX.Element {
	return (
		<div classList={{ 'app-sidebar-corner': true, collapsed: collapsed() }}>
			{props.children}
			<NavSidebarToggle
				class="app-sidebar-toggle"
				collapsed={collapsed()}
				onCollapsedChange={setCollapsed}
				expandLabel={t('app.expandSidebar')}
				collapseLabel={t('app.collapseSidebar')}
			/>
		</div>
	)
}

/** The sidebar as a drawer from the left edge, for narrow screens. */
export function MobileSidebar(props: {
	id: string
	open: boolean
	onClose: () => void
}): JSX.Element {
	return (
		<Modal
			id={props.id}
			class="app-mobile-nav-dialog"
			placement="start"
			open={props.open}
			onClose={props.onClose}
			title={t('app.mainNavigation')}
			closeLabel={t('app.closeNavigation')}
		>
			<Sidebar mobile onClose={props.onClose} />
		</Modal>
	)
}
