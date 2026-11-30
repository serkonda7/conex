/**
 * Editor of a managed bundle's device rules (`BundleRules`): alternative
 * boxes (or) of conditions (and), each condition a row of field, operator
 * and value. The edited rules may hold incomplete conditions (no ids picked,
 * empty text); {@link rulesComplete} and {@link completeRules} sort them out.
 */
import { MultiCombobox } from '@serkonda7/solid-components'
import { IconPlus, IconTrash } from '@tabler/icons-solidjs'
import {
	BUNDLE_RULE_FLAG_FIELDS,
	BUNDLE_RULE_ID_FIELDS,
	BUNDLE_RULE_ID_OPS,
	BUNDLE_RULE_NAME_OPS,
	type BundleRuleCondition,
	type BundleRuleField,
	type BundleRuleFlagField,
	type BundleRuleIdField,
	type BundleRules,
} from 'shared/src/schemas'
import type { InputEventAndTarget } from 'shared/src/types'
import { For, Index, type JSX, Match, Show, Switch } from 'solid-js'
import { t } from '../../i18n'
import { bundleRuleFieldOptions, bundleRuleKindOptions, bundleRuleOpLabel } from '../../i18n/labels'
import type { RuleOptions } from './rule_options'

type SelectEvent = Event & { currentTarget: HTMLSelectElement }
type IdCondition = Extract<BundleRuleCondition, { ids: number[] }>
type NameCondition = Extract<BundleRuleCondition, { field: 'name' }>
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
	return field === 'kind'
		? { field, op: 'is', value: 'device' }
		: { field, op: 'contains', value: '' }
}

/** Whether a condition has its value: at least one id, or a non-blank text. */
export function conditionComplete(c: BundleRuleCondition): boolean {
	if ('ids' in c) {
		return c.ids.length > 0
	}
	return c.field !== 'name' || c.value.trim() !== ''
}

/** Whether every condition of the rules is complete (they can be saved). */
export function rulesComplete(rules: BundleRules): boolean {
	return rules.every((group) => group.every(conditionComplete))
}

/**
 * The complete part of the rules, as the API takes them: incomplete
 * conditions are left out, and boxes left without a condition with them;
 * texts are trimmed.
 */
export function completeRules(rules: BundleRules): BundleRules {
	return rules
		.map((group) =>
			group
				.filter(conditionComplete)
				.map((c) => (c.field === 'name' ? { ...c, value: c.value.trim() } : c)),
		)
		.filter((group) => group.length > 0)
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
	const nameCondition = (): NameCondition | undefined =>
		props.condition.field === 'name' ? props.condition : undefined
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
			<Match when={nameCondition()}>
				{(c: () => NameCondition) => (
					<input
						id={props.id}
						class="bundle-rule-value"
						aria-label={props.label}
						placeholder={t('managedBundle.ruleText')}
						maxLength={200}
						value={c().value}
						onInput={(e: InputEventAndTarget) =>
							props.onChange({ ...c(), value: e.currentTarget.value })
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
	if (isIdField(field)) {
		return BUNDLE_RULE_ID_OPS
	}
	return field === 'name' ? BUNDLE_RULE_NAME_OPS : ['is']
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
 * Rules editor of the bundle form: "Apply to objects where" and a box per
 * alternative, its conditions joined by "and", the boxes by "or". Removing
 * the last condition of a box removes the box.
 */
export function RulesEditor(props: {
	id: string
	rules: BundleRules
	onChange: (rules: BundleRules) => void
	options: RuleOptions
}): JSX.Element {
	const newCondition = (): BundleRuleCondition => defaultCondition('device_role')
	function setGroup(gi: number, group: BundleRuleCondition[]): void {
		props.onChange(
			group.length === 0
				? props.rules.filter((_, i) => i !== gi)
				: props.rules.map((g, i) => (i === gi ? group : g)),
		)
	}
	function setCondition(gi: number, ci: number, next: BundleRuleCondition): void {
		setGroup(
			gi,
			(props.rules[gi] ?? []).map((c, i) => (i === ci ? next : c)),
		)
	}
	function removeCondition(gi: number, ci: number): void {
		setGroup(
			gi,
			(props.rules[gi] ?? []).filter((_, i) => i !== ci),
		)
	}

	return (
		<div class="bundle-rules">
			<p class="bundle-rules-heading">{t('managedBundle.rulesHeading')}</p>
			<Show
				when={props.rules.length > 0}
				fallback={<p class="empty">{t('managedBundle.rulesEmpty')}</p>}
			>
				<Index each={props.rules}>
					{(group: () => BundleRuleCondition[], gi: number) => (
						<>
							<Show when={gi > 0}>
								<p class="bundle-rule-or">{t('managedBundle.ruleOr')}</p>
							</Show>
							<fieldset
								class="bundle-rule-group"
								aria-label={t('managedBundle.ruleGroup', { n: gi + 1 })}
							>
								<Index each={group()}>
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
									onClick={() => setGroup(gi, [...group(), newCondition()])}
								>
									<IconPlus size={14} aria-hidden="true" />
									{t('managedBundle.ruleAnd')}
								</button>
							</fieldset>
						</>
					)}
				</Index>
			</Show>
			<button
				type="button"
				class="bundle-rule-add"
				title={props.rules.length > 0 ? t('managedBundle.addGroupHint') : undefined}
				onClick={() => props.onChange([...props.rules, [newCondition()]])}
			>
				<IconPlus size={14} aria-hidden="true" />
				{props.rules.length > 0 ? t('managedBundle.addGroup') : t('managedBundle.addRule')}
			</button>
		</div>
	)
}
