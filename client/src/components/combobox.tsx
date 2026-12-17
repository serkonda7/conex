import {
	Combobox as BaseCombobox,
	MultiCombobox as BaseMultiCombobox,
} from '@serkonda7/solid-components'
import type { ComponentProps, JSX } from 'solid-js'
import { t } from '../i18n'

type PickerProps<T> = Omit<T, 'searchLabel' | 'noMatchesLabel'>

export function Combobox(props: PickerProps<ComponentProps<typeof BaseCombobox>>): JSX.Element {
	return (
		<BaseCombobox
			{...props}
			searchLabel={t('common.search')}
			noMatchesLabel={t('common.noMatchingObjects')}
		/>
	)
}

export function MultiCombobox(
	props: Omit<PickerProps<ComponentProps<typeof BaseMultiCombobox>>, 'removeLabel'>,
): JSX.Element {
	return (
		<BaseMultiCombobox
			{...props}
			searchLabel={t('common.search')}
			noMatchesLabel={t('common.noMatchingObjects')}
			removeLabel={(value: string): string => t('common.removeValue', { value })}
		/>
	)
}
