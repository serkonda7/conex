/**
 * "Matched devices" section of an integration's Settings tab: the device
 * roles whose devices it is expected to know (e.g. network gear for UniFi,
 * PCs and servers for an RMM). Other devices stay off its matching column
 * and report, so patch panels or UPSs no longer clutter them. Providers
 * with `periphery_roles` (TANSS) get a second list: devices of those roles
 * are matched too, but created there as peripheries instead of PCs/servers.
 */
import { Result } from 'better-result'
import { createSignal, type JSX, Show } from 'solid-js'
import { fetch_device_roles } from '../../api/device_roles'
import { type IntegrationJson, update_integration_device_roles } from '../../api/integrations'
import { InlineError } from '../../components/feedback'
import { type FormOption, MultiSelectField } from '../../components/form'
import { t } from '../../i18n'
import { createRows, useAction } from '../../lib/resource'
import { canGlobal } from '../../lib/session'
import { deviceRoleOptions } from '../device-roles/options'
import { SettingsSection } from './detail_parts'

const sameIds = (a: string[], b: string[]): boolean => [...a].sort().join() === [...b].sort().join()

export function DeviceScopeSection(props: { integration: IntegrationJson }): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [roles, { refetch }] = createRows(fetch_device_roles, setError)
	const [values, setValues] = createSignal(props.integration.device_role_ids.map(String))
	const [peripheries, setPeripheries] = createSignal(
		props.integration.periphery_role_ids.map(String),
	)
	const [stored, setStored] = createSignal({ values: values(), peripheries: peripheries() })
	const [saved, setSaved] = createSignal(false)
	const save = useAction(setError)
	const editable = (): boolean => canGlobal('integrations.manage')
	const split = (): boolean => props.integration.capabilities.periphery_roles
	const dirty = (): boolean =>
		!sameIds(values(), stored().values) || !sameIds(peripheries(), stored().peripheries)
	// A role is either a PC/server or a periphery role: each list hides the other's picks.
	const optionsWithout = (taken: string[]): FormOption[] =>
		deviceRoleOptions(roles() ?? []).filter((o) => !taken.includes(String(o.value)))

	async function handleSave(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		setSaved(false)
		const ok = await save.run(async () => {
			const res = await update_integration_device_roles(props.integration.provider, {
				role_ids: values().map(Number),
				periphery_role_ids: split() ? peripheries().map(Number) : [],
			})
			if (Result.isOk(res)) {
				const next = {
					values: res.value.role_ids.map(String),
					peripheries: res.value.periphery_role_ids.map(String),
				}
				setValues(next.values)
				setPeripheries(next.peripheries)
				setStored(next)
			}
			return res
		})
		setSaved(ok)
	}

	const onChange =
		(set: (next: string[]) => void) =>
		(next: string[]): void => {
			setSaved(false)
			set(next)
		}

	return (
		<SettingsSection title={t('integration.deviceScope')}>
			<form class="form-stacked" onSubmit={(e: SubmitEvent) => void handleSave(e)}>
				<MultiSelectField
					id="integration-device-roles"
					label={
						split()
							? t('integration.deviceScopePcRoles')
							: t('integration.deviceScopeRoles')
					}
					values={values()}
					onChange={editable() ? onChange(setValues) : undefined}
					disabled={!editable()}
					options={
						split() ? optionsWithout(peripheries()) : deviceRoleOptions(roles() ?? [])
					}
					reload={refetch}
				/>
				<Show when={split()}>
					<MultiSelectField
						id="integration-periphery-roles"
						label={t('integration.deviceScopePeripheryRoles')}
						values={peripheries()}
						onChange={editable() ? onChange(setPeripheries) : undefined}
						disabled={!editable()}
						options={optionsWithout(values())}
						reload={refetch}
					/>
				</Show>
				<Show when={editable()}>
					<div class="form-actions">
						<button type="submit" disabled={save.pending() || !dirty()}>
							{save.pending() ? t('common.saving') : t('common.save')}
						</button>
						<Show when={saved() && !save.pending()}>
							<span class="text-success" role="status">
								{t('integration.saved')}
							</span>
						</Show>
					</div>
				</Show>
			</form>
			<InlineError message={error()} />
		</SettingsSection>
	)
}
