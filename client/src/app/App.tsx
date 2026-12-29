/**
 * App shell: the session gate (first-run setup, login) and, once signed in,
 * the top bar, sidebar and the one page shown for the current URL.
 */
import { IconMenu2 } from '@tabler/icons-solidjs'
import {
	createEffect,
	createRenderEffect,
	createSignal,
	createUniqueId,
	type JSX,
	lazy,
	Match,
	onCleanup,
	onMount,
	Show,
	Switch,
} from 'solid-js'
import { logout, type SessionUser } from '../api/auth'
import { type SignedOutReason, set_unauthorized_handler } from '../api/client'
import { Loading } from '../components/feedback'
import { type Locale, locale, t } from '../i18n'
import { clearDrafts, setDraftUser } from '../lib/floorplan_draft'
import { loadUserPreferences } from '../lib/preferences'
import { queryClient } from '../lib/query'
import { goTo, navigate, path, routeSegments } from '../lib/router'
import { setSessionAccess, setSessionUserHandler } from '../lib/session'
import { homePath, refreshTenantContext, setTenantContextScoped } from '../lib/tenant_context'
import { CreateTicketButton } from '../pages/tickets/button'
import { APP_TITLE, LoginPage, SetupPage } from './auth_page'
import { CommandPalette, CommandPaletteButton } from './command_palette'
import { IntegrationErrorBanner } from './integration_error_banner'
import { NotificationBell } from './notification_bell'
import { RouteContent } from './route_content'
import { pageTitle, preloadRoute, routeDocs } from './routes'
import { MobileSidebar, Sidebar, SidebarCorner } from './sidebar'
import { TenantContextSelector } from './tenant_context_selector'
import { UpdateBanner } from './update_banner'
import { HelpLink, LogoutButton, UserMenu } from './user_menu'
import { ViewAsBanner } from './view_as_banner'

/** Printable documents render on their own, without the app shell. */
const PrintPage = lazy(async () => ({
	default: (await import('../pages/print/document')).PrintPage,
}))

/** The pages of a live preview, embedded by the document editors. */
const LivePreviewPage = lazy(async () => ({
	default: (await import('../pages/print/live')).LivePreviewPage,
}))

function isPrintRoute(routePath: string): boolean {
	return routeSegments(routePath)[0] === 'print'
}

/**
 * Routes in-app anchors that have no click handler of their own through
 * `goTo`. Modified and middle clicks are left to the browser, which opens
 * its own tab; anchors whose handler already called `goTo` are skipped.
 */
function onLinkClick(e: MouseEvent): void {
	if (e.defaultPrevented || e.button !== 0 || !(e.target instanceof Element)) {
		return
	}
	if (e.ctrlKey || e.metaKey || e.shiftKey) {
		return
	}
	const anchor = e.target.closest('a[href]')
	if (
		!(anchor instanceof HTMLAnchorElement) ||
		anchor.target !== '' ||
		anchor.hasAttribute('download')
	) {
		return
	}
	const href = anchor.getAttribute('href') ?? ''
	if (href.startsWith('/') && !href.startsWith('//')) {
		goTo(e, href)
	}
}

/** Start loading the destination chunk before the click, without fetching its data. */
function preloadLink(e: Event): void {
	const href = e.target instanceof Element ? e.target.closest('a')?.getAttribute('href') : null
	if (!href?.startsWith('/') || href.startsWith('//')) {
		return
	}
	preloadRoute(href)
}

/** App icon and name, linking home; on the collapsed sidebar rail only the icon shows. */
function Brand(): JSX.Element {
	return (
		<a href={homePath()} class="app-topbar-brand">
			<img
				src={`${import.meta.env.BASE_URL}conex-icon.svg`}
				alt=""
				class="app-brand-icon"
				width="22"
				height="22"
			/>
			<span class="app-brand-name">{APP_TITLE}</span>
		</a>
	)
}

/** Signed-in layout; `user` drives the permission-dependent parts. */
function Workspace(props: { user: SessionUser; onLogout: () => void }): JSX.Element {
	const navigationId = createUniqueId()
	const mobileQuery = window.matchMedia('(max-width: 48rem)')
	const [mobile, setMobile] = createSignal(mobileQuery.matches)
	const [navigationOpen, setNavigationOpen] = createSignal(false)
	const [paletteOpen, setPaletteOpen] = createSignal(false)
	const closeNavigation = (): void => {
		setNavigationOpen(false)
	}

	onMount(() => {
		const onResize = (): void => {
			setMobile(mobileQuery.matches)
			closeNavigation()
		}
		mobileQuery.addEventListener('change', onResize)
		onCleanup(() => mobileQuery.removeEventListener('change', onResize))
	})

	// Users limited to tenants; with a single one the context selector is fixed.
	const isScoped = (): boolean => props.user.tenant_ids !== null
	const singleTenant = (): number | null => {
		const ids = props.user.tenant_ids
		return ids?.length === 1 ? (ids[0] ?? null) : null
	}
	const fixedContext = (): boolean => isScoped() && (props.user.tenant_ids?.length ?? 0) <= 1
	// Tenant create is limited to global users with `edit` (server-enforced).
	const canAddTenants = (): boolean => props.user.permissions.includes('edit') && !isScoped()

	createEffect(() => {
		document.title = `${pageTitle(path())} · ${APP_TITLE}`
	})
	// Before the page mounts: pages read the session while they render.
	createRenderEffect(() => {
		loadUserPreferences(props.user.username)
		setDraftUser(props.user.username)
		setSessionAccess({
			permissions: props.user.permissions,
			tenantIds: props.user.tenant_ids,
			employeeId: props.user.employee_id,
		})
		setTenantContextScoped(fixedContext())
		if (props.user.permissions.includes('view')) {
			void refreshTenantContext()
		}
	})
	onCleanup(() => {
		loadUserPreferences(null)
		setDraftUser(null)
		setSessionAccess({ permissions: [], tenantIds: null, employeeId: null })
		// Cached rows belong to the session's user and tenant scope.
		queryClient.clear()
	})

	return (
		<>
			<header class="app-topbar">
				<Show
					when={mobile()}
					fallback={
						<SidebarCorner>
							<Brand />
						</SidebarCorner>
					}
				>
					<button
						type="button"
						class="app-mobile-nav-toggle"
						aria-label={t('app.openNavigation')}
						aria-expanded={navigationOpen()}
						aria-controls={navigationId}
						aria-haspopup="dialog"
						onClick={() => setNavigationOpen(true)}
					>
						<IconMenu2 size={22} aria-hidden="true" />
					</button>
				</Show>
				<TenantContextSelector scoped={fixedContext()} canAdd={canAddTenants()} />
				<CreateTicketButton scopeTenantId={singleTenant()} />
				<div class="app-topbar-search">
					<CommandPaletteButton onOpen={() => setPaletteOpen(true)} />
				</div>
				<Show when={mobile()}>
					<div class="app-topbar-actions">
						<Brand />
					</div>
				</Show>
				<div class="app-topbar-user">
					<HelpLink href={routeDocs(path())} />
					<NotificationBell />
					<UserMenu user={props.user} />
					<LogoutButton onLogout={props.onLogout} />
				</div>
			</header>
			<CommandPalette open={paletteOpen()} setOpen={setPaletteOpen} />
			<div class="app-body">
				<Show when={mobile()} fallback={<Sidebar />}>
					<MobileSidebar
						id={navigationId}
						open={navigationOpen()}
						onClose={closeNavigation}
					/>
				</Show>
				<div class="app-main">
					<UpdateBanner />
					<IntegrationErrorBanner />
					<Show when={props.user.view_as}>
						{(role: () => { id: number; name: string }) => (
							<ViewAsBanner roleName={role().name} />
						)}
					</Show>
					<main class="app-content" id="main">
						{/* Remount the page for each path so it fetches fresh data. */}
						<Show when={path()} keyed>
							{(routePath: string) => <RouteContent routePath={routePath} />}
						</Show>
					</main>
				</div>
			</div>
		</>
	)
}

function App(props: {
	session: Promise<{ user: SessionUser | null; replaced: boolean; needsSetup: boolean }>
}): JSX.Element {
	/** undefined while the session is checked, null when signed out. */
	const [user, setUser] = createSignal<SessionUser | null | undefined>(undefined)
	const [needsSetup, setNeedsSetup] = createSignal(false)
	/** Set when a newer login elsewhere ended this session; the login page says so. */
	const [replaced, setReplaced] = createSignal(false)

	onMount(async () => {
		document.title = APP_TITLE
		document.addEventListener('click', onLinkClick)
		document.addEventListener('auxclick', onLinkClick)
		onCleanup(() => {
			document.removeEventListener('click', onLinkClick)
			document.removeEventListener('auxclick', onLinkClick)
		})

		const initial = await props.session
		setNeedsSetup(initial.needsSetup)
		setReplaced(initial.replaced)
		setUser(initial.user)
	})

	// A 401 can answer any request once the server session timed out.
	set_unauthorized_handler((reason: SignedOutReason) => {
		setReplaced(reason === 'replaced')
		setUser(null)
	})
	// Viewing as another role changes permissions: cached rows reload under them.
	setSessionUserHandler((next: SessionUser) => {
		setUser(next)
		void queryClient.resetQueries()
	})

	// A deliberate logout starts the next login on the home page (the next user
	// may be someone else); a timed-out session (401) keeps the URL to resume.
	async function handleLogout(): Promise<void> {
		if (!navigate('/')) {
			return // unsaved work: the user chose to stay
		}
		// Plans may be sensitive: no drafts stay behind on this machine.
		clearDrafts()
		await logout()
		setUser(null)
	}

	function handleSetupDone(admin: SessionUser): void {
		setNeedsSetup(false)
		setUser(admin)
	}

	return (
		<div class="app-shell" onPointerDown={preloadLink} onFocusIn={preloadLink}>
			<Show when={!isPrintRoute(path())}>
				<a class="skip-link" href="#main">
					{t('app.skipToContent')}
				</a>
			</Show>
			{/* Remount everything on a language switch so labels computed once refresh. */}
			<Show when={locale() as Locale | null} keyed>
				{(_loc: Locale) => (
					<Switch>
						<Match when={user() === undefined}>
							<main class="app-content">
								<Loading message={t('common.loading')} />
							</main>
						</Match>
						<Match when={needsSetup()}>
							<SetupPage
								onDone={handleSetupDone}
								onAlreadyDone={() => setNeedsSetup(false)}
							/>
						</Match>
						<Match when={user()}>
							{(current: () => SessionUser) => (
								<Show
									when={!isPrintRoute(path())}
									fallback={
										<Show
											when={routeSegments(path())[1] === 'live'}
											fallback={<PrintPage routePath={path()} />}
										>
											<LivePreviewPage />
										</Show>
									}
								>
									<Workspace
										user={current()}
										onLogout={() => void handleLogout()}
									/>
								</Show>
							)}
						</Match>
						<Match when={user() === null}>
							<LoginPage
								replaced={replaced()}
								onLogin={(next: SessionUser) => {
									setReplaced(false)
									setUser(next)
								}}
							/>
						</Match>
					</Switch>
				)}
			</Show>
		</div>
	)
}

export default App
