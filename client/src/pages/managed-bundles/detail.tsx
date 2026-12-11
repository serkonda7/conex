import { bundleMetrics } from 'shared/src/bundle_rules'
import type { BillingLineMetricConfig } from 'shared/src/schemas'
import { createSignal, For, type JSX, Show } from 'solid-js'
import {
	delete_managed_bundle,
	fetch_managed_bundle,
	type ManagedBundleRow,
} from '../../api/service_catalog'
import {
	DetailHeader,
	DetailShell,
	DetailSubtitle,
	useDetailDelete,
} from '../../components/detail_page'
import { InlineError } from '../../components/feedback'
import { t } from '../../i18n'
import { billingLineLabel, billingMetricHint } from '../../i18n/labels'
import { createRecord } from '../../lib/resource'
import { BundleMatches } from './matches'
import { useRuleOptions } from './rule_options'
import { RulesSummary } from './rule_summary'

/**
 * /managed-bundles/:id — managed bundle detail: header with description and
 * billing metrics, the rules as sentences and the devices and VMs
 * they match.
 */
export function ManagedBundleDetailPage(props: { id: number }): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const id = (): number => props.id
	const [bundle] = createRecord(id, fetch_managed_bundle, setError)
	const ruleOptions = useRuleOptions(setError)
	/** Every metric the bundle bills: of its rule boxes and per contract. */
	const metrics = (): BillingLineMetricConfig[] => {
		const b = bundle()
		return b ? bundleMetrics(b.billing_metrics, b.device_rules) : []
	}

	const handleDelete = useDetailDelete({
		noun: 'noun.managedBundle',
		name: () => bundle()?.name,
		id: props.id,
		remove: delete_managed_bundle,
		setError,
		listRoute: '/managed-bundles',
	})

	return (
		<div>
			<DetailShell
				name={bundle()?.name}
				record={bundle}
				loadingText={t('managedBundle.loadingOne')}
				emptyText={t('managedBundle.notFound')}
			>
				<DetailHeader
					name={bundle()?.name}
					editHref={`/managed-bundles/${props.id}/edit`}
					onDelete={handleDelete}
				/>
				<DetailSubtitle description={bundle()?.description} />
				<p class="billing-bundle-metrics">
					<span class="text-muted">{t('managedBundle.billingMetrics')}:</span>{' '}
					<Show
						when={metrics().length > 0}
						fallback={<span class="text-muted">{t('managedBundle.notBilled')}</span>}
					>
						<For each={metrics()}>
							{(m: BillingLineMetricConfig) => (
								<span class="badge" title={billingMetricHint(m.metric)}>
									{billingLineLabel(m)}
									<Show when={m.metric === 'sum' && m.step}>
										{(step: () => number) =>
											` · ${t('managedBundle.sumStepShort', { step: step() })}`
										}
									</Show>
								</span>
							)}
						</For>
					</Show>
				</p>
			</DetailShell>

			<Show when={bundle()}>
				{(b: () => ManagedBundleRow) => (
					<>
						<div class="section-header">
							<h3 id="managed-bundle-rules">{t('managedBundle.rulesTitle')}</h3>
						</div>
						<RulesSummary rules={b().device_rules} options={ruleOptions} />
						<BundleMatches
							id="managed-bundle-matches"
							rules={() => b().device_rules}
							roleLabel={ruleOptions.roleLabel}
						/>
					</>
				)}
			</Show>

			<InlineError message={error()} />
		</div>
	)
}
