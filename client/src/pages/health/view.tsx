/**
 * /health — read-only server status for `settings.manage` holders: uptime, memory,
 * CPU, request timings and the database, from `GET /health/details`.
 * Refreshes itself every few seconds while open.
 */
import { IconRefresh } from '@tabler/icons-solidjs'
import { Result } from 'better-result'
import type { RouteTimingJson } from 'shared/src/types'
import {
	createEffect,
	createResource,
	createSignal,
	For,
	type JSX,
	onCleanup,
	onMount,
	Show,
} from 'solid-js'
import { fetch_health_details, type HealthDetailsJson } from '../../api/health'
import { InlineError, Loading } from '../../components/feedback'
import { Hint } from '../../components/form'
import { IconLabel } from '../../components/icon_label'
import { locale, t, tp } from '../../i18n'
import { formatTime } from '../../lib/time'

/** Auto-refresh interval. */
const REFRESH_MS = 5000

function num(value: number, digits = 1): string {
	return new Intl.NumberFormat(locale(), { maximumFractionDigits: digits }).format(value)
}

function bytes(value: number): string {
	return t('health.megabytes', { size: num(value / (1024 * 1024)) })
}

function ms(value: number): string {
	return t('health.milliseconds', { value: num(value, 2) })
}

/** Seconds as `3 d 4 h 5 min`, largest units only. */
function duration(totalSeconds: number): string {
	const d = Math.floor(totalSeconds / 86_400)
	const h = Math.floor((totalSeconds % 86_400) / 3600)
	const m = Math.floor((totalSeconds % 3600) / 60)
	if (d > 0) {
		return t('health.uptimeDays', { d, h })
	}
	if (h > 0) {
		return t('health.uptimeHours', { h, m })
	}
	return t('health.uptimeMinutes', { m, s: Math.floor(totalSeconds % 60) })
}

function Sheet(props: { data: HealthDetailsJson }): JSX.Element {
	const d = (): HealthDetailsJson => props.data
	return (
		<>
			<section class="spec-sheet" aria-label={t('health.title')}>
				<section aria-label={t('health.sectionServer')}>
					<h4>{t('health.sectionServer')}</h4>
					<dl>
						<dt>{t('health.version')}</dt>
						<dd>{d().version}</dd>
						<dt>{t('health.startedAt')}</dt>
						<dd>{formatTime(d().started_at / 1000)}</dd>
						<dt>{t('health.uptime')}</dt>
						<dd>{duration(d().uptime_s)}</dd>
						<dt>{t('health.runtime')}</dt>
						<dd>
							Bun {d().runtime.bun} · {d().runtime.platform}/{d().runtime.arch}
						</dd>
						<dt>{t('health.pid')}</dt>
						<dd>{d().runtime.pid}</dd>
					</dl>
				</section>
				<section aria-label={t('health.sectionResources')}>
					<h4>{t('health.sectionResources')}</h4>
					<dl>
						<dt>{t('health.rss')}</dt>
						<dd>{bytes(d().memory.rss)}</dd>
						<dt>{t('health.heap')}</dt>
						<dd>
							{bytes(d().memory.heap_used)} / {bytes(d().memory.heap_total)}
						</dd>
						<dt>{t('health.cpuAvg')}</dt>
						<dd>{t('health.percent', { value: num(d().cpu.avg_percent) })}</dd>
						<dt>{t('health.loadAvg')}</dt>
						<dd>
							{d()
								.cpu.load_avg.map((l) => num(l, 2))
								.join(' · ')}{' '}
							({tp('health.cpus', d().runtime.cpus)})
						</dd>
						<dt>{t('health.eventLoopLag')}</dt>
						<dd>{ms(d().event_loop_lag_ms)}</dd>
					</dl>
				</section>
				<section aria-label={t('health.sectionDatabase')}>
					<h4>{t('health.sectionDatabase')}</h4>
					<Show
						when={d().database.ok}
						fallback={<InlineError message={d().database.error} />}
					>
						<dl>
							<dt>{t('health.dbLatency')}</dt>
							<dd>{ms(d().database.latency_ms ?? 0)}</dd>
							<dt>{t('health.dbVersion')}</dt>
							<dd>PostgreSQL {d().database.version}</dd>
							<dt>{t('health.dbSize')}</dt>
							<dd>{bytes(d().database.size_bytes ?? 0)}</dd>
							<dt>{t('health.dbConnections')}</dt>
							<dd>{d().database.connections}</dd>
						</dl>
					</Show>
				</section>
			</section>

			<section class="spec-sheet" aria-label={t('health.sectionRequests')}>
				<section aria-label={t('health.sectionRequests')}>
					<h4>{t('health.sectionRequests')}</h4>
					<dl>
						<dt>{t('health.requestsTotal')}</dt>
						<dd>{num(d().requests.total, 0)}</dd>
						<dt>{t('health.byStatus')}</dt>
						<dd>
							2xx {d().requests.by_status['2xx']} · 3xx{' '}
							{d().requests.by_status['3xx']} · 4xx {d().requests.by_status['4xx']} ·
							5xx {d().requests.by_status['5xx']}
						</dd>
					</dl>
				</section>
				<section aria-label={t('health.latency')}>
					<h4>{t('health.latency')}</h4>
					<dl>
						<dt>p50</dt>
						<dd>{ms(d().requests.p50_ms)}</dd>
						<dt>p95</dt>
						<dd>{ms(d().requests.p95_ms)}</dd>
						<dt>p99</dt>
						<dd>{ms(d().requests.p99_ms)}</dd>
					</dl>
					<Hint>{tp('health.latencyHint', d().requests.sample_size)}</Hint>
				</section>
			</section>

			<h3>{t('health.slowestRoutes')}</h3>
			<table class="health-routes">
				<thead>
					<tr>
						<th>{t('health.route')}</th>
						<th class="num">{t('health.count')}</th>
						<th class="num">{t('health.avg')}</th>
						<th class="num">{t('health.max')}</th>
					</tr>
				</thead>
				<tbody>
					<For each={d().requests.slowest_routes}>
						{(r: RouteTimingJson) => (
							<tr>
								<td>
									<code>{r.route}</code>
								</td>
								<td class="num">{num(r.count, 0)}</td>
								<td class="num">{ms(r.avg_ms)}</td>
								<td class="num">{ms(r.max_ms)}</td>
							</tr>
						)}
					</For>
				</tbody>
			</table>
		</>
	)
}

/** Server status page. */
export function HealthPage(): JSX.Element {
	const [data, { refetch }] = createResource(fetch_health_details)
	// The last good figures stay shown while a refresh is in flight or failed.
	const [last, setLast] = createSignal<HealthDetailsJson | null>(null)
	createEffect(() => {
		const res = data()
		if (res && Result.isOk(res)) {
			setLast(res.value)
		}
	})
	const error = (): string | null => {
		const res = data()
		return res && Result.isError(res) ? res.error.message : null
	}

	onMount(() => {
		const timer = setInterval(() => void refetch(), REFRESH_MS)
		onCleanup(() => clearInterval(timer))
	})

	return (
		<div class="health-page">
			<div class="page-header">
				<h2>{t('health.title')}</h2>
				<button type="button" onClick={() => void refetch()}>
					<IconLabel icon={IconRefresh}>{t('health.refresh')}</IconLabel>
				</button>
			</div>
			<p class="page-subtitle">{t('health.subtitle')}</p>
			<InlineError message={error()} alert />
			<Show
				when={last()}
				fallback={
					<Show when={data.loading}>
						<Loading message={t('common.loading')} />
					</Show>
				}
			>
				{(d: () => HealthDetailsJson) => <Sheet data={d()} />}
			</Show>
		</div>
	)
}
