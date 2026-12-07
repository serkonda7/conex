/** Shared plumbing for the valibot request validators used by the routes. */
import type { Context } from 'hono'
import { formatValibotIssues } from 'shared/src/schemas'
import type * as v from 'valibot'
import { jsonError } from '../util/http'

/**
 * Error hook for `vValidator`. Replaces valibot's default issue array with the
 * `{ error: string }` shape every other endpoint returns, which is what
 * `client/src/api/client.ts` reads.
 */
export function onValidationError<T extends v.GenericSchema>(
	result: v.SafeParseResult<T>,
	c: Context,
): Response | undefined {
	if (result.success) {
		return undefined
	}

	return jsonError(c, formatValibotIssues(result.issues), 400)
}
