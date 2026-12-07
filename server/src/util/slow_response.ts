import type { Context } from 'hono'

/**
 * Lifts Bun's idle timeout (10 s) for this request: a model reply can take
 * minutes before the first byte is sent. No-op outside `Bun.serve`.
 */
export function allowSlowResponse(c: Context): void {
	const server = c.env as { timeout?: (req: Request, seconds: number) => void } | undefined
	server?.timeout?.(c.req.raw, 0)
}
