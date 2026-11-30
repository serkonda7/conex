/**
 * Editor of a managed bundle's rules (`BundleRules`): alternative
 * boxes (or) of conditions (and), each condition a row of field, operator
 * and value. The edited rules may hold incomplete conditions (no ids
 * picked); {@link rulesComplete} and {@link completeRules} sort them out.
 */
import { MultiCombobox } from '@serkonda7/solid-components'
import { IconPlus, IconTrash } from '@tabler/icons-solidjs'
import {
	BUNDLE_RULE_FLAG_FIELDS,
	BUNDLE_RULE_ID_FIELDS,
	BUNDLE_RULE_ID_OPS,
	type BundleRuleCondition,
	type BundleRuleField,
	type BundleRuleFlagField,
	type BundleRuleGroup,
	type BundleRuleIdField,
	type BundleRules,
	OBJECT_BILLING_METRICS,
	type ObjectBillingMetric,
	PRESENCE_NAME_MAX,
} from 'shared/src/schemas'
import type { InputEventAndTarget } from 'shared/src/types'
import { For, Index, type JSX, Match, Show, Switch } from 'solid-js'
import { t } from '../../i18n'
import {
	billingMetricHint,
	billingMetricLabel,
	bundleRuleFieldOptions,
	bundleRuleKindOptions,
	bundleRuleOpLabel,
} from '../../i18n/labels'
import type { RuleOptions } from './rule_options'

type SelectEvent = Event & { currentTarget: HTMLSelectElement }
type IdCondition = Extract<BundleRuleCondition, { ids: number[] }>
type KindCondition = Extract<BundleRuleCondition, { field: 'kind' }>
type FlagCondition = Extract<BundleRuleCondition, { field: BundleRuleFlagField }>

function isIdField(field: string): field is BundleRuleIdField {
	return (BUNDLE_RULE_ID_FIELDS as readonly string[]).includes(field)
}

function isFlagField(field: string): field is BundleRuleFlagField {
	return (BUNDLE_RULE_FLAG_FIELDS as readonly string[]).includes(field)
}

/** A new condition on `field` with its default operator and an empty value. */
function defaultCondition(field: BundleRuleField): BundleRuleCondition {
	if (isIdField(field)) {
		return { field, op: 'in', ids: [] }
	}
	if (isFlagField(field)) {
		return { field, op: 'is', value: true } as FlagCondition
	}
	return { field, op: 'is', value: 'device' }
}

/** Whether a condition has its value: at least one id. */
export function conditionComplete(c: BundleRuleCondition): boolean {
	return !('ids' in c) || c.ids.length > 0
}

/** Whether every condition of the rules is complete (they can be saved). */
export function rulesComplete(rules: BundleRules): boolean {
	return rules.every((group) => group.conditions.every(conditionComplete))
}

/**
 * The complete part of the rules, as the API takes them: incomplete
 * conditions are left out, and boxes left without a condition with them;
 * flat-rate names are trimmed, blank ones dropped.
 */
export function completeRules(rules: BundleRules): BundleRules {
	return rules
		.map((group): BundleRuleGroup => {
			const { presence_name, ...rest } = group
			const name = presence_name?.trim() ?? ''
			return {
				...rest,
				conditions: group.conditions.filter(conditionComplete),
				...(name !== '' && group.metrics.includes('presence')
					? { presence_name: name }
					: {}),
			}
		})
		.filter((group) => group.conditions.length > 0)
}

/** Value control of a condition, by field. */
function ConditionValue(props: {
	id: string
	label: string
	condition: BundleRuleCondition
	onChange: (next: BundleRuleCondition) => void
	options: RuleOptions
}): JSX.Element {
	const idCondition = (): IdCondition | undefined =>
		'ids' in props.condition ? props.condition : undefined
	const kindCondition = (): KindCondition | undefined =>
		props.condition.field === 'kind' ? props.condition : undefined
	const flagCondition = (): FlagCondition | undefined =>
		isFlagField(props.condition.field) ? (props.condition as FlagCondition) : undefined
	return (
		<Switch>
			<Match when={idCondition()}>
				{(c: () => IdCondition) => (
					<MultiCombobox
						id={props.id}
						class="bundle-rule-value"
						ariaLabel={props.label}
						values={c().ids.map(String)}
						onChange={(values: string[]) =>
							props.onChange({ ...c(), ids: values.map(Number) })
						}
						options={props.options.options(c().field)}
						onOpen={() => props.options.reload(c().field)}
						searchLabel={t('common.search')}
						noMatchesLabel={t('common.noMatchingObjects')}
						removeLabel={(label: string): string =>
							t('common.removeValue', { value: label })
						}
					/>
				)}
			</Match>
			<Match when={kindCondition()}>
				{(c: () => KindCondition) => (
					<select
						id={props.id}
						class="bundle-rule-value"
						aria-label={props.label}
						value={c().value}
						onChange={(e: SelectEvent) =>
							props.onChange({
								...c(),
								value: e.currentTarget.value as KindCondition['value'],
							})
						}
					>
						<For each={bundleRuleKindOptions()}>
							{(o: { value: string; label: string }) => (
								<option value={o.value}>{o.label}</option>
							)}
						</For>
					</select>
				)}
			</Match>
			<Match when={flagCondition()}>
				{(c: () => FlagCondition) => (
					<select
						id={props.id}
						class="bundle-rule-value"
						aria-label={props.label}
						value={String(c().value)}
						onChange={(e: SelectEvent) =>
							props.onChange({ ...c(), value: e.currentTarget.value === 'true' })
						}
					>
						<option value="true">{t('common.yes')}</option>
						<option value="false">{t('common.no')}</option>
					</select>
				)}
			</Match>
		</Switch>
	)
}

/** Operators a field offers; fields with a single one show it as text. */
function opsOf(field: BundleRuleField): readonly BundleRuleCondition['op'][] {
	return isIdField(field) ? BUNDLE_RULE_ID_OPS : ['is']
}

/** One condition row: field, operator, value and remove button. */
function ConditionRow(props: {
	id: string
	/** Position shown in the accessible names, e.g. `2.1`. */
	n: string
	condition: BundleRuleCondition
	onChange: (next: BundleRuleCondition) => void
	onRemove: () => void
	options: RuleOptions
}): JSX.Element {
	const ops = (): readonly BundleRuleCondition['op'][] => opsOf(props.condition.field)
	return (
		<div class="bundle-rule-row">
			<select
				id={`${props.id}-field`}
				class="bundle-rule-field"
				aria-label={t('managedBundle.ruleField', { n: props.n })}
				value={props.condition.field}
				onChange={(e: SelectEvent) =>
					props.onChange(defaultCondition(e.currentTarget.value as BundleRuleField))
				}
			>
				<For each={bundleRuleFieldOptions()}>
					{(o: { value: BundleRuleField; label: string }) => (
						<option value={o.value}>{o.label}</option>
					)}
				</For>
			</select>
			<Show
				when={ops().length > 1}
				fallback={<span class="bundle-rule-op">{bundleRuleOpLabel(ops()[0] ?? 'is')}</span>}
			>
				<select
					id={`${props.id}-op`}
					class="bundle-rule-op"
					aria-label={t('managedBundle.ruleOp', { n: props.n })}
					value={props.condition.op}
					onChange={(e: SelectEvent) =>
						props.onChange({
							...props.condition,
							op: e.currentTarget.value,
						} as BundleRuleCondition)
					}
				>
					<For each={ops()}>
						{(op: BundleRuleCondition['op']) => (
							<option value={op}>{bundleRuleOpLabel(op)}</option>
						)}
					</For>
				</select>
			</Show>
			<ConditionValue
				id={`${props.id}-value`}
				label={t('managedBundle.ruleValue', { n: props.n })}
				condition={props.condition}
				onChange={props.onChange}
				options={props.options}
			/>
			<button
				type="button"
				class="bundle-rule-remove"
				aria-label={t('managedBundle.removeCondition', { n: props.n })}
				title={t('managedBundle.removeCondition', { n: props.n })}
				onClick={() => props.onRemove()}
			>
				<IconTrash size={16} aria-hidden="true" />
			</button>
		</div>
	)
}

/**
 * Checkboxes of what a box's objects are billed as, in catalog order; a
 * checked flat rate takes an optional custom name (a billing line of its own).
 */
function GroupMetrics(props: {
	id: string
	n: number
	group: BundleRuleGroup
	onChange: (patch: Partial<BundleRuleGroup>) => void
}): JSX.Element {
	function toggle(metric: ObjectBillingMetric, on: boolean): void {
		const metrics = OBJECT_BILLING_METRICS.filter((m) =>
			m === metric ? on : props.group.metrics.includes(m),
		)
		props.onChange(
			metrics.includes('presence') ? { metrics } : { metrics, presence_name: undefined },
		)
	}
	return (
		<fieldset
			class="bundle-rule-metrics"
			aria-label={t('managedBundle.ruleMetricsLabel', { n: props.n })}
		>
			<span class="bundle-rule-metrics-label">{t('managedBundle.ruleMetrics')}</span>
			<For each={OBJECT_BILLING_METRICS}>
				{(metric: ObjectBillingMetric) => (
					<label class="field-checkbox-label" title={billingMetricHint(metric)}>
						<input
							id={`${props.id}-${metric}`}
							type="checkbox"
							checked={props.group.metrics.includes(metric)}
							onChange={(e: Event & { currentTarget: HTMLInputElement }) =>
								toggle(metric, e.currentTarget.checked)
							}
						/>
						<span>{billingMetricLabel(metric)}</span>
					</label>
				)}
			</For>
			<Show when={props.group.metrics.includes('presence')}>
				<input
					id={`${props.id}-presence-name`}
					class="bundle-rule-presence-name"
					aria-label={t('managedBundle.presenceName', { n: props.n })}
					title={t('managedBundle.presenceNameHint')}
					placeholder={t('managedBundle.presenceNamePlaceholder')}
					maxLength={PRESENCE_NAME_MAX}
					value={props.group.presence_name ?? ''}
					onInput={(e: InputEventAndTarget) =>
						props.onChange({ presence_name: e.currentTarget.value })
					}
				/>
			</Show>
		</fieldset>
	)
}

/**
 * Rules editor of the bundle form: "Apply to objects where" and a box per
 * alternative, its conditions joined by "and", the boxes by "or", each box
 * with what its objects are billed as. Removing the last condition of a box
 * removes the box.
 */
export function RulesEditor(props: {
	id: string
	rules: BundleRules
	onChange: (rules: BundleRules) => void
	options: RuleOptions
}): JSX.Element {
	const newCondition = (): BundleRuleCondition => defaultCondition('device_role')
	const newGroup = (): BundleRuleGroup => ({ conditions: [newCondition()], metrics: ['objects'] })
	function setGroup(gi: number, patch: Partial<BundleRuleGroup>): void {
		props.onChange(
			patch.conditions?.length === 0
				? props.rules.filter((_, i) => i !== gi)
				: props.rules.map((g, i) => (i === gi ? { ...g, ...patch } : g)),
		)
	}
	const conditionsOf = (gi: number): BundleRuleCondition[] => props.rules[gi]?.conditions ?? []
	function setCondition(gi: number, ci: number, next: BundleRuleCondition): void {
		setGroup(gi, { conditions: conditionsOf(gi).map((c, i) => (i === ci ? next : c)) })
	}
	function removeCondition(gi: number, ci: number): void {
		setGroup(gi, { conditions: conditionsOf(gi).filter((_, i) => i !== ci) })
	}

	return (
		<div class="bundle-rules">
			<p class="bundle-rules-heading">{t('managedBundle.rulesHeading')}</p>
			<Show
				when={props.rules.length > 0}
				fallback={<p class="empty">{t('managedBundle.rulesEmpty')}</p>}
			>
				<Index each={props.rules}>
					{(group: () => BundleRuleGroup, gi: number) => (
						<>
							<Show when={gi > 0}>
								<p class="bundle-rule-or">{t('managedBundle.ruleOr')}</p>
							</Show>
							<fieldset
								class="bundle-rule-group"
								aria-label={t('managedBundle.ruleGroup', { n: gi + 1 })}
							>
								<Index each={group().conditions}>
									{(condition: () => BundleRuleCondition, ci: number) => (
										<>
											<Show when={ci > 0}>
												<p class="bundle-rule-and">
													{t('managedBundle.ruleAnd')}
												</p>
											</Show>
											<ConditionRow
												id={`${props.id}-${gi}-${ci}`}
												n={`${gi + 1}.${ci + 1}`}
												condition={condition()}
												onChange={(next: BundleRuleCondition) =>
													setCondition(gi, ci, next)
												}
												onRemove={() => removeCondition(gi, ci)}
												options={props.options}
											/>
										</>
									)}
								</Index>
								<button
									type="button"
									class="bundle-rule-add"
									title={t('managedBundle.addConditionHint')}
									onClick={() =>
										setGroup(gi, {
											conditions: [...group().conditions, newCondition()],
										})
									}
								>
									<IconPlus size={14} aria-hidden="true" />
									{t('managedBundle.ruleAnd')}
								</button>
								<GroupMetrics
									id={`${props.id}-${gi}-metric`}
									n={gi + 1}
									group={group()}
									onChange={(patch: Partial<BundleRuleGroup>) =>
										setGroup(gi, patch)
									}
								/>
							</fieldset>
						</>
					)}
				</Index>
			</Show>
			<button
				type="button"
				class="bundle-rule-add"
				title={props.rules.length > 0 ? t('managedBundle.addGroupHint') : undefined}
				onClick={() => props.onChange([...props.rules, newGroup()])}
			>
				<IconPlus size={14} aria-hidden="true" />
				{props.rules.length > 0 ? t('managedBundle.addGroup') : t('managedBundle.addRule')}
			</button>
		</div>
	)
}
