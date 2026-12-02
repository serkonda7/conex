import { Pill } from '@serkonda7/solid-components'
import type { DeviceServiceJson } from 'shared/src/types'
import { For, type JSX, Show } from 'solid-js'
import { t } from '../../i18n'
import type { QueryResource } from '../../lib/resource'

type ServiceBundle = DeviceServiceJson['bundles'][number]

/**
 * Pills above the detail card of a device, VM or employee: every managed bundle whose
 * rules match it, each with the SLA its tenant contracted for that bundle;
 * hidden when no bundle applies.
 */
export function ManagedServicePill(props: {
	service: QueryResource<DeviceServiceJson | null>
}): JSX.Element {
	const bundles = (): ServiceBundle[] => props.service()?.bundles ?? []
	return (
		<Show when={bundles().length > 0}>
			<div class="tenant-subheading">
				<ul class="pill-list">
					<For each={bundles()}>
						{(b: ServiceBundle): JSX.Element => (
							<li>
								<Pill variant="neutral">
									{b.name}
									{' · '}
									<Show
										when={b.service_level}
										fallback={
											<span class="text-muted">
												{t('device.bundleNotContracted')}
											</span>
										}
									>
										{(
											level: () => NonNullable<
												ServiceBundle['service_level']
											>,
										) => level().name}
									</Show>
								</Pill>
							</li>
						)}
					</For>
				</ul>
			</div>
		</Show>
	)
}
