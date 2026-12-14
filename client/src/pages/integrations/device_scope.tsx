/**
 * "Matched devices" section of an integration's Settings tab: the device
 * roles whose devices it is expected to know (e.g. network gear for UniFi,
 * PCs and servers for an RMM). Other devices stay off its matching column
 * and report, so patch panels or UPSs no longer clutter them.
 */
import { Result } from 'better-result'
import { createSignal, type JSX, Show } from 'solid-js'
import { fetch_device_roles } from '../../api/device_roles'
import { type IntegrationJson, update_integration_device_roles } from '../../api/integrations'
import { InlineError } from '../../components/feedback'
import { MultiSelectField } from '../../components/form'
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
	const [stored, setStored] = createSignal(values())
	const [saved, setSaved] = createSignal(false)
	const save = useAction(setError)
	const editable = (): boolean => canGlobal('integrations.manage')
	const dirty = (): boolean => !sameIds(values(), stored())

	async function handleSave(e: SubmitEvent): Promise<void> {
		e.preventDefault()
		setSaved(false)
		const ok = await save.run(async () => {
			const res = await update_integration_device_roles(props.integration.provider, {
				role_ids: values().map(Number),
			})
			if (Result.isOk(res)) {
				const next = res.value.role_ids.map(String)
				setValues(next)
				setStored(next)
			}
			return res
		})
		setSaved(ok)
	}

	const onChange = (next: string[]): void => {
		setSaved(false)
		setValues(next)
	}

	return (
		<SettingsSection title={t('integration.deviceScope')}>
			<form class="form-stacked" onSubmit={(e: SubmitEvent) => void handleSave(e)}>
				<MultiSelectField
					id="integration-device-roles"
					label={t('integration.deviceScopeRoles')}
					values={values()}
					onChange={editable() ? onChange : undefined}
					disabled={!editable()}
					options={deviceRoleOptions(roles() ?? [])}
					reload={refetch}
				/>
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
