/**
 * Session lifetime limits.
 *
 * Shared because the server enforces them and the client mirrors the idle
 * timeout to clear the vault from an unattended screen at the same moment.
 */

/** A session ends this long after its last authenticated request. */
export const SESSION_IDLE_TIMEOUT_S = 4 * 60 * 60

/**
 * The server refreshes a session's `last_seen_at` at most this often, so
 * read requests do not write. Validity adds this as slack: the session
 * never ends before the idle timeout, at most this much after it.
 */
export const SESSION_TOUCH_INTERVAL_S = 60

/** A session ends this long after login, no matter how active it was. */
export const SESSION_ABSOLUTE_TIMEOUT_S = 5 * 24 * 60 * 60

/**
 * `code` of the 401 body for a session that a newer login of the same user
 * ended: signing in ends the user's other sessions.
 */
export const SESSION_REPLACED_CODE = 'session_replaced'
