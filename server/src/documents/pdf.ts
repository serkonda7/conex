/**
 * Prints a client print page to PDF with a headless Chrome (`Bun.WebView`).
 * Nothing is stored: the profile is Bun's temporary one and the PDF only
 * passes through memory.
 */
import { Result } from 'better-result'
import { ExternalServiceError, RateLimitedError, ServiceUnavailableError } from '../db/errors'

/** Renders running at once; each is a tab of the one Chrome process. */
const MAX_CONCURRENT = 2
/** Requests waiting for a slot before further ones are turned away. */
const MAX_QUEUED = 8
/** Renders one user may have running or waiting, so one user can't fill the queue. */
const MAX_PER_USER = 2
/** Longest one render may take once it has its slot. */
const RENDER_TIMEOUT_MS = 60_000
const POLL_MS = 100

export interface PdfRequest {
	/** Origin of the client, from the server config only: it receives the session cookie. */
	origin: string
	/** Path and query of the print page, built by the server. */
	path: string
	/** `Cookie` header of the requester's session. */
	cookie: string
	/** Chrome executable; `BUN_CHROME_PATH` or auto-detected without. */
	chromePath?: string
	/** The requester, for the per-user limit. */
	user: number
	/** Aborted when the client went away: a waiting render is then skipped. */
	signal?: AbortSignal
}

let active = 0
const waiting: (() => void)[] = []
/** Renders running or waiting per user. */
const perUser = new Map<number, number>()

async function withSlot<T>(
	request: Pick<PdfRequest, 'user' | 'signal'>,
	run: () => Promise<Result<T, Error>>,
): Promise<Result<T, Error>> {
	const mine = perUser.get(request.user) ?? 0
	if (mine >= MAX_PER_USER) {
		return Result.err(new RateLimitedError('Too many PDFs requested at once, try again'))
	}
	if (active >= MAX_CONCURRENT && waiting.length >= MAX_QUEUED) {
		return Result.err(new RateLimitedError('Too many PDFs are being created, try again'))
	}
	perUser.set(request.user, mine + 1)
	if (active < MAX_CONCURRENT) {
		active++
	} else {
		// The finishing render hands its slot over, so `active` stays.
		await new Promise<void>((resolve) => waiting.push(resolve))
	}
	try {
		if (request.signal?.aborted) {
			return Result.err(new ExternalServiceError('The request was cancelled'))
		}
		return await run()
	} finally {
		const left = (perUser.get(request.user) ?? 1) - 1
		if (left > 0) {
			perUser.set(request.user, left)
		} else {
			perUser.delete(request.user)
		}
		const next = waiting.shift()
		if (next) {
			next()
		} else {
			active--
		}
	}
}

interface PausedRequest {
	requestId: string
	request: { url: string; headers: Record<string, string> }
}

type Send = <T = unknown>(method: string, params?: Record<string, unknown>) => Promise<T>

/**
 * `view.cdp` one command at a time: a second one while one is pending throws,
 * and paused requests arrive in parallel.
 */
function queuedCdp(view: Bun.WebView): Send {
	let last: Promise<unknown> = Promise.resolve()
	return <T>(method: string, params?: Record<string, unknown>): Promise<T> => {
		const next = last.then(() => view.cdp<T>(method, params))
		// The caller handles the failure; the queue goes on.
		last = next.catch(() => undefined)
		return next
	}
}

/**
 * Adds the session cookie to this view's requests for `origin` and blocks all
 * other hosts. Not `Network.setCookie`: all views share one cookie jar, so
 * concurrent renders would take over each other's session.
 */
async function signIn(
	view: Bun.WebView,
	send: Send,
	origin: string,
	cookie: string,
): Promise<void> {
	view.addEventListener('Fetch.requestPaused', (event: unknown) => {
		// The CDP params; `MessageEvent` has no `data` type without the DOM lib.
		const { requestId, request } = (event as { data: PausedRequest }).data
		const command =
			new URL(request.url).origin === origin
				? send('Fetch.continueRequest', {
						requestId,
						headers: [
							...Object.entries(request.headers)
								.filter(([name]) => name.toLowerCase() !== 'cookie')
								.map(([name, value]) => ({ name, value })),
							{ name: 'Cookie', value: cookie },
						],
					})
				: send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' })
		// Fails only once the view is closed.
		command.catch(() => undefined)
	})
	await send('Network.enable')
	// The HTTP cache is shared between views, too.
	await send('Network.setCacheDisabled', { cacheDisabled: true })
	await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] })
}

async function print(view: Bun.WebView, request: PdfRequest): Promise<Uint8Array> {
	// `cdp` needs a first navigation.
	await view.navigate('about:blank')
	const send = queuedCdp(view)
	await signIn(view, send, request.origin, request.cookie)
	await view.navigate(new URL(request.path, request.origin).href)
	for (;;) {
		const state = await view.evaluate<{ ready: boolean; error: string | null }>(
			'({ ready: document.body?.dataset.printReady === "true", error: document.body?.dataset.printError ?? null })',
		)
		if (state.error !== null) {
			throw new Error(state.error)
		}
		if (state.ready) {
			break
		}
		await Bun.sleep(POLL_MS)
	}
	const { data } = await send<{ data: string }>('Page.printToPDF', {
		preferCSSPageSize: true,
		printBackground: true,
		marginTop: 0,
		marginBottom: 0,
		marginLeft: 0,
		marginRight: 0,
		// PDF bookmarks from the headings.
		generateDocumentOutline: true,
	})
	return Buffer.from(data, 'base64')
}

async function render(request: PdfRequest): Promise<Result<Uint8Array, Error>> {
	let view: Bun.WebView
	try {
		view = new Bun.WebView({
			width: 1280,
			height: 1600,
			// `url: false`: never attach to a Chrome somebody is using.
			backend: { type: 'chrome', url: false, path: request.chromePath },
		})
	} catch (cause) {
		console.error('Could not start Chrome:', cause)
		return Result.err(new ServiceUnavailableError('PDF export: Chrome could not be started'))
	}
	let timer: ReturnType<typeof setTimeout> | undefined
	try {
		const timeout = new Promise<never>((_resolve, reject) => {
			timer = setTimeout(() => reject(new Error('Timed out')), RENDER_TIMEOUT_MS)
		})
		return Result.ok(await Promise.race([print(view, request), timeout]))
	} catch (cause) {
		console.error('PDF rendering failed:', cause)
		return Result.err(new ExternalServiceError('The PDF could not be created'))
	} finally {
		clearTimeout(timer)
		// Also ends the polling of a timed out render.
		view.close()
	}
}

export function renderPdf(request: PdfRequest): Promise<Result<Uint8Array, Error>> {
	return withSlot(request, () => render(request))
}
