import { expect, test } from '@playwright/test'
import { e2eLogoutUsername, loginAsE2E } from './helpers'

/**
 * Logout regression (#123): leaving a page via `navigate('/')` does not always
 * update the path synchronously (a form route goes back through history), and
 * logout read that as "the user chose to stay" and did nothing. Logout must
 * work from any page, land on the login form with the username focused, and
 * stay signed out after a reload.
 *
 * Signs in as its own user without the shared `storageState`: an account has
 * one session, so logging `e2e-user` in or out would sign out every other test.
 * Serial for the same reason: each login replaces the previous test's session.
 */
test.use({ storageState: { cookies: [], origins: [] } })
test.describe.configure({ mode: 'serial' })

for (const start of ['/devices', '/devices/add']) {
	test(`logout from ${start}`, async ({ page }) => {
		await loginAsE2E(page, e2eLogoutUsername)
		await page.goto(start)
		await expect(page).toHaveTitle(/ · CoNex$/)
		await page.getByRole('button', { name: 'Abmelden' }).click()

		const username = page.getByLabel('Benutzername')
		await expect(username).toBeFocused()
		// The login form replaces the signed-in page without a reload, so the tab
		// could still reveal the previous user’s page or object name.
		await expect(page).toHaveTitle('CoNex')
		await expect(page).not.toHaveURL(/\/devices/)

		await page.reload()
		await expect(page.getByLabel('Benutzername')).toBeVisible()
		await expect(page.getByRole('link', { name: 'CoNex', exact: true })).toHaveCount(0)
	})
}
