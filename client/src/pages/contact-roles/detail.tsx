import { createSignal, type JSX } from 'solid-js'
import { delete_contact_role, fetch_contact_role } from '../../api/contact_roles'
import {
	DetailHeader,
	DetailShell,
	DetailSubtitle,
	useDetailDelete,
} from '../../components/detail_page'
import { InlineError } from '../../components/feedback'
import { t } from '../../i18n'
import { createRecord } from '../../lib/resource'

/** /contact-roles/:id — contact role detail: name and description. */
export function ContactRoleDetailPage(props: { id: number }): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const id = (): number => props.id
	const [role] = createRecord(id, fetch_contact_role, setError)

	const handleDelete = useDetailDelete({
		noun: 'noun.contactRole',
		name: () => role()?.name,
		id: props.id,
		remove: delete_contact_role,
		setError,
		listRoute: '/contact-roles',
	})

	return (
		<div>
			<DetailShell
				name={role()?.name}
				record={role}
				loadingText={t('contactRole.loadingOne')}
				emptyText={t('contactRole.notFound')}
			>
				<DetailHeader
					name={role()?.name}
					editHref={`/contact-roles/${props.id}/edit`}
					onDelete={handleDelete}
				/>
				<DetailSubtitle description={role()?.description} />
			</DetailShell>

			<InlineError message={error()} />
		</div>
	)
}
