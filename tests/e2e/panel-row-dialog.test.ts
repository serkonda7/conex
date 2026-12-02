import { expect, type Page, test } from '@playwright/test'

// Auth comes from `auth.setup.ts` storageState — no per-test login.

async function findId(page: Page, path: string, key: string, value: string): Promise<number> {
	const res = await page.request.get(
		`/api/${path}?search=${encodeURIComponent(value)}&page=1&limit=200`,
	)
	expect(res.ok()).toBeTruthy()
	const body = (await res.json()) as { items: ({ id: number } & Record<string, unknown>)[] }
	const match = body.items.find((item) => item[key] === value)
	expect(match, `${path} "${value}" is seeded`).toBeDefined()
	return match?.id ?? 0
}

async function addPort(
	page: Page,
	deviceId: number,
	data: Record<string, unknown>,
): Promise<number> {
	const res = await page.request.post(`/api/devices/${deviceId}/interfaces`, { data })
	expect(res.ok(), await res.text()).toBeTruthy()
	return ((await res.json()) as { id: number }).id
}

test('panel row dialog keeps focus in the port name inputs while typing', async ({ page }) => {
	const typeId = await findId(page, 'device-types', 'model', 'E2E 1U Switch')
	const roleId = await findId(page, 'device-roles', 'name', 'E2E Role')
	const created = await page.request.post('/api/devices', {
		data: {
			device_type_id: typeId,
			device_role_id: roleId,
			name: `E2E Panel Focus ${Date.now()}`,
			tenant_id: null,
		},
	})
	expect(created.ok()).toBeTruthy()
	const { id } = (await created.json()) as { id: number }
	try {
		const rearId = await addPort(page, id, { name: 'R1', kind: '8p8c', side: 'rear' })
		await addPort(page, id, {
			name: 'F1',
			kind: '8p8c',
			side: 'front',
			rear_port_id: rearId,
			rear_port_position: 1,
		})

		await page.goto(`/devices/${id}`)
		await page.getByRole('button', { name: 'F1 / R1 bearbeiten' }).click()
		const dialog = page.getByRole('dialog')
		await expect(dialog).toBeVisible()

		// Each keystroke must keep the same input focused, so the text lands in one piece.
		for (const [inputId, typed] of [
			['#panel-row-rear-name', 'R1-new'],
			['#panel-row-front-name', 'F1-new'],
		] as const) {
			const input = dialog.locator(inputId)
			await input.click()
			await input.press('End')
			await input.pressSequentially('-new')
			await expect(input).toBeFocused()
			await expect(input).toHaveValue(typed)
		}

		await dialog.getByRole('button', { name: 'Speichern', exact: true }).click()
		await expect(dialog).toBeHidden()
		await expect(page.getByRole('button', { name: 'F1-new / R1-new bearbeiten' })).toBeVisible()
	} finally {
		await page.request.delete(`/api/devices/${id}`)
	}
})
