import { createSignal, type JSX } from 'solid-js'
import {
	type ContactRoleRow,
	create_contact_role,
	fetch_contact_role,
	update_contact_role,
} from '../../api/contact_roles'
import { DescriptionField, FormPage, NameField } from '../../components/form'
import { t } from '../../i18n'
import { type FormValues, submit_entity_form, text, useEntityForm } from '../../lib/form'
import { queryParam, useFormReturnRoute } from '../../lib/router'

/** Contact role create (`id` omitted) or edit form. */
function ContactRoleForm(props: { id?: number }): JSX.Element {
	// `?name=` comes from the search typed into an opener's dropdown.
	const [name, setName] = createSignal(queryParam('name'))
	const [description, setDescription] = createSignal('')

	const form = useEntityForm({
		id: props.id,
		load: fetch_contact_role,
		fill: (row: ContactRoleRow) => {
			setName(row.name)
			setDescription(row.description ?? '')
		},
	})
	const prefix = form.editing ? 'contact-role-edit' : 'contact-role'
	const backTo = useFormReturnRoute('/contact-roles', props.id)

	async function handleSubmit(e: SubmitEvent): Promise<void> {
		await submit_entity_form(e, {
			form,
			name: name(),
			body: (values: FormValues) => ({
				name: values.name,
				description: text(description()),
			}),
			create: create_contact_role,
			update: update_contact_role,
			navigateTo: backTo(),
			reset: () => {
				setName('')
				setDescription('')
			},
		})
	}

	return (
		<FormPage
			form={form}
			title={form.editing ? t('contactRole.editTitle') : t('contactRole.addTitle')}
			name={form.record()?.name}
			loadingText={t('contactRole.loadingOne')}
			cancelTo={backTo()}
			onSubmit={handleSubmit}
		>
			<NameField
				id={`${prefix}-name`}
				placeholder={t('contactRole.namePlaceholder')}
				value={name()}
				onInput={setName}
				autofocus
			/>
			<DescriptionField
				id={`${prefix}-description`}
				value={description()}
				onInput={setDescription}
			/>
		</FormPage>
	)
}

/** /contact-roles/add — contact role create form. */
export function ContactRoleAddPage(): JSX.Element {
	return <ContactRoleForm />
}

/** /contact-roles/:id/edit — contact role edit form. */
export function ContactRoleEditPage(props: { id: number }): JSX.Element {
	return <ContactRoleForm id={props.id} />
}
