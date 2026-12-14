/**
 * Basic in-process profiling for `GET /health/details`: request timings
 * (recorded by `requestTimingMiddleware`), process and runtime figures. All in
 * memory and reset on restart; no persistence, no per-user data.
 */
import os from 'node:os'
import { createMiddleware } from 'hono/factory'
import { routePath } from 'hono/route'
import type { HealthDetailsJson } from 'shared/src/schemas'

/** Request durations kept for the percentiles (newest win). */
const SAMPLE_SIZE = 1000

/** Routes listed as the slowest. */
const TOP_ROUTES = 10

interface RouteStats {
	count: number
	total_ms: number
	max_ms: number
}

const samples = new Float64Array(SAMPLE_SIZE)
let sampleCount = 0
let requestsTotal = 0
const byStatus = { '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0 }
const routes = new Map<string, RouteStats>()

function record(route: string, status: number, ms: number): void {
	samples[sampleCount % SAMPLE_SIZE] = ms
	sampleCount++
	requestsTotal++
	const cls = status >= 500 ? '5xx' : status >= 400 ? '4xx' : status >= 300 ? '3xx' : '2xx'
	byStatus[cls]++
	const stats = routes.get(route)
	if (stats) {
		stats.count++
		stats.total_ms += ms
		stats.max_ms = Math.max(stats.max_ms, ms)
	} else {
		routes.set(route, { count: 1, total_ms: ms, max_ms: ms })
	}
}

/**
 * Times every request and files it under its route pattern
 * (`GET /devices/:id`), so ids do not grow the table.
 */
export const requestTimingMiddleware = createMiddleware(async (c, next) => {
	const start = performance.now()
	await next()
	const ms = performance.now() - start
	// The last matched route is the handler; unmatched requests share one bucket.
	const pattern = routePath(c, -1)
	const route = pattern && !pattern.endsWith('*') ? pattern : '(unmatched)'
	record(`${c.req.method} ${route}`, c.res.status, ms)
})

function percentile(sorted: Float64Array, p: number): number {
	if (sorted.length === 0) {
		return 0
	}
	const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)
	return round(sorted[Math.max(0, idx)] ?? 0)
}

function round(value: number, digits = 2): number {
	const f = 10 ** digits
	return Math.round(value * f) / f
}

/** Delay of a macrotask behind the current work: a rough event-loop lag. */
function eventLoopLag(): Promise<number> {
	const start = performance.now()
	return new Promise((resolve) => setImmediate(() => resolve(round(performance.now() - start))))
}

export type ProfilingSnapshot = Omit<HealthDetailsJson, 'status' | 'version' | 'database'>

/** Current figures; cheap enough to call on every page refresh. */
export async function profilingSnapshot(): Promise<ProfilingSnapshot> {
	// Process uptime, not module load: the CPU counters start with the process.
	const uptime_s = process.uptime()
	const mem = process.memoryUsage()
	const cpu = process.cpuUsage()
	const user_s = cpu.user / 1e6
	const system_s = cpu.system / 1e6
	const sorted = samples.slice(0, Math.min(sampleCount, SAMPLE_SIZE)).sort()
	const slowest = [...routes.entries()]
		.map(([route, s]) => ({
			route,
			count: s.count,
			avg_ms: round(s.total_ms / s.count),
			max_ms: round(s.max_ms),
		}))
		.sort((a, b) => b.avg_ms - a.avg_ms)
		.slice(0, TOP_ROUTES)

	return {
		started_at: Math.round(Date.now() - uptime_s * 1000),
		uptime_s: round(uptime_s, 0),
		runtime: {
			bun: Bun.version,
			platform: process.platform,
			arch: process.arch,
			pid: process.pid,
			cpus: os.availableParallelism(),
		},
		memory: {
			rss: mem.rss,
			heap_used: mem.heapUsed,
			heap_total: mem.heapTotal,
			external: mem.external,
		},
		cpu: {
			user_s: round(user_s),
			system_s: round(system_s),
			avg_percent: uptime_s > 0 ? round(((user_s + system_s) / uptime_s) * 100, 1) : 0,
			load_avg: os.loadavg().map((l) => round(l)),
		},
		event_loop_lag_ms: await eventLoopLag(),
		requests: {
			total: requestsTotal,
			by_status: { ...byStatus },
			sample_size: sorted.length,
			p50_ms: percentile(sorted, 50),
			p95_ms: percentile(sorted, 95),
			p99_ms: percentile(sorted, 99),
			slowest_routes: slowest,
		},
	}
}
