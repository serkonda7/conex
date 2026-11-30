import type { BundleRuleCondition, BundleRules } from 'shared/src/schemas'
import { Index, type JSX, Show } from 'solid-js'
import { t } from '../../i18n'
import { bundleRuleFieldLabel, bundleRuleKindLabel, bundleRuleOpLabel } from '../../i18n/labels'
import type { RuleOptions } from './rule_options'

/** Value of a condition as read-only text: names of ids, a quoted text, … */
function conditionValue(c: BundleRuleCondition, options: RuleOptions): JSX.Element {
	switch (c.field) {
		case 'name':
			return <q>{c.value}</q>
		case 'kind':
			return <strong>{bundleRuleKindLabel(c.value)}</strong>
		case 'backed_up':
		case 'm365_linked':
			return <strong>{c.value ? t('common.yes') : t('common.no')}</strong>
		default:
			return <strong>{c.ids.map((id) => options.name(c.field, id)).join(' · ')}</strong>
	}
}

/**
 * Read-only rules of a bundle detail page: a box per alternative with its
 * conditions as sentences ("Device role is one of Server · Linux"), joined
 * by "and" within a box and "or" between boxes.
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
					{(group: () => BundleRuleCondition[], gi: number) => (
						<>
							<Show when={gi > 0}>
								<p class="bundle-rule-or">{t('managedBundle.ruleOr')}</p>
							</Show>
							<ul class="bundle-rule-group bundle-rule-summary">
								<Index each={group()}>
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
							</ul>
						</>
					)}
				</Index>
			</div>
		</Show>
	)
}
