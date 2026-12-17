import { describe, expect, test } from 'bun:test'
import { dashboardSwitchTarget } from './dashboard_path'

/**
 * Regression: the dashboard is the home page of the tenant context (a tenant's
 * detail page with one tenant selected, else the tenant list). Picking another
 * tenant, group or "all" in the top bar while on the dashboard kept the old
 * page, so it showed a tenant other than the selected one.
 */
describe('dashboardSwitchTarget', () => {
	test('switches between dashboard pages', () => {
		expect(dashboardSwitchTarget('/tenants', '/tenants/7')).toBe('/tenants/7')
		expect(dashboardSwitchTarget('/tenants/3', '/tenants/7')).toBe('/tenants/7')
		expect(dashboardSwitchTarget('/tenants/3/', '/tenants')).toBe('/tenants')
	})

	test('stays when already on the home page', () => {
		expect(dashboardSwitchTarget('/tenants?q=acme', '/tenants')).toBeNull()
		expect(dashboardSwitchTarget('/tenants/7#racks', '/tenants/7')).toBeNull()
	})

	test('stays off the dashboard', () => {
		expect(dashboardSwitchTarget('/devices', '/tenants/7')).toBeNull()
		expect(dashboardSwitchTarget('/tenants/add', '/tenants/7')).toBeNull()
		expect(dashboardSwitchTarget('/tenants/3/edit', '/tenants/7')).toBeNull()
	})
})
