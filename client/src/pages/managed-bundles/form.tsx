import {
	type BillingMetricConfig,
	type BundleRules,
	CONTRACT_BILLING_METRICS,
	type ContractBillingMetric,
	type ManagedBundleUpdate,
} from 'shared/src/schemas'
import { createSignal, For, type JSX, Show } from 'solid-js'
import {
	create_managed_bundle,
	fetch_managed_bundle,
	type ManagedBundleRow,
	update_managed_bundle,
} from '../../api/service_catalog'
import {
	DescriptionField,
	Field,
	FormPage,
	FormSection,
	Hint,
	NameField,
} from '../../components/form'
import { t } from '../../i18n'
import { billingMetricHint, billingMetricLabel } from '../../i18n/labels'
import { type FormValues, submit_entity_form, text, useEntityForm } from '../../lib/form'
import { queryParam, useFormReturnRoute } from '../../lib/router'
import { canGlobal } from '../../lib/session'
import { BundleMatches } from './matches'
import { useRuleOptions } from './rule_options'
import { RulesSummary } from './rule_summary'
import { completeRules, RulesEditor, rulesComplete, sumStepsError } from './rules_editor'

/**
 * Contract metrics of the bundle (the rule boxes set the object metrics): a
 * checkbox per metric with what it counts.
 */
function BillingMetricsField(props: {
	prefix: string
	metrics: ReadonlySet<ContractBillingMetric>
	onToggle: (metric: ContractBillingMetric, on: boolean) => void
	disabled?: boolean
}): JSX.Element {
	return (
		<Field
			label={t('managedBundle.contractMetrics')}
			hint={<Hint>{t('managedBundle.billingHint')}</Hint>}
		>
			<div class="billing-metric-list">
				<For each={CONTRACT_BILLING_METRICS}>
					{(metric: ContractBillingMetric) => (
						<label class="field-checkbox-label">
							<input
								id={`${props.prefix}-metric-${metric}`}
								type="checkbox"
								checked={props.metrics.has(metric)}
								disabled={props.disabled}
								onChange={(e: Event & { currentTarget: HTMLInputElement }) =>
									props.onToggle(metric, e.currentTarget.checked)
								}
							/>
							<span>
								{billingMetricLabel(metric)}
								<span class="field-hint">{billingMetricHint(metric)}</span>
							</span>
						</label>
					)}
				</For>
			</div>
		</Field>
	)
}

/** Managed bundle create (`id` omitted) or edit form. */
function ManagedBundleForm(props: { id?: number }): JSX.Element {
	// `?name=` comes from the search typed into an opener's dropdown.
	const [name, setName] = createSignal(queryParam('name'))
	const [description, setDescription] = createSignal('')
	const [metrics, setMetrics] = createSignal<ReadonlySet<ContractBillingMetric>>(new Set())
	const [rules, setRules] = createSignal<BundleRules>([])
	const form = useEntityForm({
		id: props.id,
		load: fetch_managed_bundle,
		fill: (row: ManagedBundleRow) => {
			setName(row.name)
			setDescription(row.description ?? '')
			setMetrics(
				new Set(
					CONTRACT_BILLING_METRICS.filter((m) =>
						row.billing_metrics.some((c) => c.metric === m),
					),
				),
			)
			setRules(row.device_rules)
		},
	})
	const ruleOptions = useRuleOptions(form.setError)
	function toggleMetric(metric: ContractBillingMetric, on: boolean): void {
		const next = new Set(metrics())
		if (on) {
			next.add(metric)
		} else {
			next.delete(metric)
		}
		setMetrics(next)
	}
	/** Checked metrics in catalog order. */
	const billingMetrics = (): BillingMetricConfig[] =>
		CONTRACT_BILLING_METRICS.filter((m) => metrics().has(m)).map((metric) => ({ metric }))
	const prefix = form.editing ? 'managed-bundle-edit' : 'managed-bundle'
	const backTo = useFormReturnRoute('/managed-bundles', props.id)

	async function handleSubmit(e: SubmitEvent): Promise<void> {
		await submit_entity_form(e, {
			form,
			name: name(),
			validate: () => {
				if (!rulesComplete(rules())) {
					return t('managedBundle.ruleIncomplete')
				}
				const sumError = sumStepsError(rules())
				return sumError === null ? null : t(sumError)
			},
			body: (values: FormValues) => ({
				name: values.name,
				description: text(description()),
				billing_metrics: billingMetrics(),
				device_rules: completeRules(rules()),
			}),
			create: create_managed_bundle,
			// Rules and metrics need `billing.manage`; without it they stay as they are.
			update: (
				id: number,
				{ device_rules, billing_metrics, ...patch }: ManagedBundleUpdate,
			) =>
				update_managed_bundle(
					id,
					canGlobal('billing.manage')
						? { ...patch, device_rules, billing_metrics }
						: patch,
				),
			navigateTo: backTo(),
			reset: () => {
				setName('')
				setDescription('')
				setMetrics(new Set<ContractBillingMetric>())
				setRules([])
			},
		})
	}

	return (
		<FormPage
			form={form}
			title={form.editing ? t('managedBundle.editTitle') : t('managedBundle.addTitle')}
			name={form.record()?.name}
			loadingText={t('managedBundle.loadingOne')}
			cancelTo={backTo()}
			onSubmit={handleSubmit}
			aside={
				<BundleMatches
					id={`${prefix}-matches`}
					rules={() => completeRules(rules())}
					live
					incomplete={!rulesComplete(rules())}
					roleLabel={ruleOptions.roleLabel}
				/>
			}
		>
			<NameField
				id={`${prefix}-name`}
				placeholder={t('managedBundle.namePlaceholder')}
				value={name()}
				onInput={setName}
				autofocus
			/>
			<DescriptionField
				id={`${prefix}-description`}
				value={description()}
				onInput={setDescription}
			/>
			<FormSection title={t('managedBundle.rulesTitle')}>
				<Field label={t('managedBundle.coveredObjects')}>
					<Show
						when={canGlobal('billing.manage')}
						fallback={<RulesSummary rules={rules()} options={ruleOptions} />}
					>
						<RulesEditor
							id={`${prefix}-rules`}
							rules={rules()}
							onChange={setRules}
							options={ruleOptions}
						/>
					</Show>
				</Field>
			</FormSection>
			<FormSection title={t('managedBundle.billingSection')}>
				<BillingMetricsField
					prefix={prefix}
					metrics={metrics()}
					onToggle={toggleMetric}
					disabled={!canGlobal('billing.manage')}
				/>
			</FormSection>
		</FormPage>
	)
}

/** /managed-bundles/add — managed bundle create form. */
export function ManagedBundleAddPage(): JSX.Element {
	return <ManagedBundleForm />
}

/** /managed-bundles/:id/edit — managed bundle edit form. Saves back to the list when opened from it. */
export function ManagedBundleEditPage(props: { id: number }): JSX.Element {
	return <ManagedBundleForm id={props.id} />
}
