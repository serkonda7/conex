import {
	type BundleRuleCondition,
	type BundleRuleGroup,
	type BundleRules,
	SUM_STEP_DEFAULT,
} from 'shared/src/schemas'
import { For, Index, type JSX, Show } from 'solid-js'
import { t } from '../../i18n'
import {
	billingMetricHint,
	billingMetricLabel,
	bundleRuleFieldLabel,
	bundleRuleKindLabel,
	bundleRuleOpLabel,
	moduleLabel,
	sumFieldLabel,
} from '../../i18n/labels'
import type { RuleOptions } from './rule_options'

/** Value of a condition as read-only text: names of ids, a kind, a module, yes or no. */
function conditionValue(c: BundleRuleCondition, options: RuleOptions): JSX.Element {
	switch (c.field) {
		case 'kind':
			return <strong>{bundleRuleKindLabel(c.value)}</strong>
		case 'module':
			return <strong>{moduleLabel(c.value)}</strong>
		case 'm365_linked':
			return <strong>{c.value ? t('common.yes') : t('common.no')}</strong>
		default:
			return <strong>{c.ids.map((id) => options.name(c.field, id)).join(' · ')}</strong>
	}
}

/**
 * Read-only rules of a bundle detail page: a box per alternative with its
 * conditions as sentences ("Device role is one of Server · Linux"), joined
 * by "and" within a box and "or" between boxes, and what the box bills.
 */
export function RulesSummary(props: { rules: BundleRules; options: RuleOptions }): JSX.Element {
	return (
		<Show
			when={props.rules.length > 0}
			fallback={<p class="text-muted">{t('managedBundle.noRules')}</p>}
		>
			<div class="bundle-rules">
				<p class="bundle-rules-heading">{t('managedBundle.rulesHeading')}</p>
				<Index each={props.rules}>
					{(group: () => BundleRuleGroup, gi: number) => (
						<>
							<Show when={gi > 0}>
								<p class="bundle-rule-or">{t('managedBundle.ruleOr')}</p>
							</Show>
							<ul class="bundle-rule-group bundle-rule-summary">
								<Index each={group().conditions}>
									{(condition: () => BundleRuleCondition, ci: number) => (
										<li>
											<Show when={ci > 0}>
												<span class="bundle-rule-and">
													{t('managedBundle.ruleAnd')}
												</span>{' '}
											</Show>
											{bundleRuleFieldLabel(condition().field)}{' '}
											{bundleRuleOpLabel(condition().op)}{' '}
											{conditionValue(condition(), props.options)}
										</li>
									)}
								</Index>
								<li class="bundle-rule-metrics">
									<span class="bundle-rule-metrics-label">
										{t('managedBundle.ruleMetrics')}
									</span>
									<Show
										when={group().metrics.length > 0}
										fallback={
											<span class="text-muted">
												{t('managedBundle.notBilled')}
											</span>
										}
									>
										<For each={group().metrics}>
											{(metric: string) => (
												<span
													class="badge"
													title={billingMetricHint(metric)}
												>
													{billingMetricLabel(metric)}
													<Show
														when={
															metric === 'presence' &&
															group().presence_name
														}
													>
														{(name: () => string) => `: ${name()}`}
													</Show>
													<Show
														when={metric === 'sum' && group().sum_field}
													>
														{(field: () => string) =>
															`: ${sumFieldLabel(field())} · ${t(
																'managedBundle.sumStepShort',
																{
																	step:
																		group().sum_step ??
																		SUM_STEP_DEFAULT,
																},
															)}`
														}
													</Show>
												</span>
											)}
										</For>
									</Show>
								</li>
							</ul>
						</>
					)}
				</Index>
			</div>
		</Show>
	)
}
