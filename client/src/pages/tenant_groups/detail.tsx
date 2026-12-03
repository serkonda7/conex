import { createSignal, For, type JSX, Show } from 'solid-js'
import {
	delete_tenant_group,
	fetch_tenant_group,
	fetch_tenants,
	type TenantWithCounts,
} from '../../api/tenancy'
import {
	DetailCard,
	DetailHeader,
	DetailShell,
	DetailSubtitle,
	useDetailDelete,
} from '../../components/detail_page'
import { InlineError } from '../../components/feedback'
import { Markdown } from '../../components/markdown'
import { t, tp } from '../../i18n'
import { createRecord, createRowsFor } from '../../lib/resource'

/** /tenant-groups/:id — tenant group detail with its member tenants. */
export function TenantGroupDetailPage(props: { id: number }): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const id = (): number => props.id
	const [group] = createRecord(id, fetch_tenant_group, setError)
	const [tenants] = createRowsFor(id, (key: number) => fetch_tenants({ group: [key] }), setError)

	const handleDelete = useDetailDelete({
		noun: 'noun.tenantGroup',
		name: () => group()?.name,
		id: props.id,
		remove: delete_tenant_group,
		setError,
		listRoute: '/tenant-groups',
	})

	return (
		<div>
			<DetailShell
				name={group()?.name}
				record={group}
				loadingText={t('tenantGroup.loadingOne')}
				emptyText={t('tenantGroup.notFound')}
			>
				<DetailHeader
					name={group()?.name}
					editHref={`/tenant-groups/${props.id}/edit`}
					onDelete={handleDelete}
				/>
				<DetailSubtitle description={group()?.description} />

				<DetailCard label={t('tenantGroup.details')}>
					<dt>{tp('entity.tenant', 2)}</dt>
					<dd>
						<Show when={!tenants.loading} fallback="…">
							<Show when={(tenants() ?? []).length > 0} fallback="—">
								<ul class="tenant-sites">
									<For each={tenants()}>
										{(tenant: TenantWithCounts): JSX.Element => (
											<li>
												<a href={`/tenants/${tenant.id}`}>{tenant.name}</a>
											</li>
										)}
									</For>
								</ul>
							</Show>
						</Show>
					</dd>
					<dt>{t('common.comments')}</dt>
					<dd>
						<Markdown text={group()?.comments} />
					</dd>
				</DetailCard>
			</DetailShell>

			<InlineError message={error()} />
		</div>
	)
}
