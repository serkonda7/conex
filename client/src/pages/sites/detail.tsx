import {
	IconDeviceDesktop,
	IconDevices,
	IconLocation,
	IconNetwork,
	IconServer,
	IconStack3,
} from '@tabler/icons-solidjs'
import { templateNeeds } from 'shared/src/documents'
import { createSignal, type JSX, Show } from 'solid-js'
import { fetch_all_document_templates } from '../../api/document_templates'
import { fetch_drawings } from '../../api/floorplan_drawings'
import {
	delete_site,
	fetch_locations,
	fetch_site,
	fetch_site_counts,
	fetch_tenant,
} from '../../api/tenancy'
import { AttachmentsSection, createOwnerImages } from '../../components/attachments'
import {
	DetailHeader,
	DetailShell,
	type DetailStat,
	DetailStats,
	DetailSubtitle,
	RecordLink,
	SpecSheetComments,
	useDetailDelete,
} from '../../components/detail_page'
import {
	DocumentExportDialog,
	type ExportTemplate,
	exportDropdown,
} from '../../components/document_export_dialog'
import { InlineError } from '../../components/feedback'
import { t, tp } from '../../i18n'
import { createDerived, createRecord, createRows, createRowsFor } from '../../lib/resource'
import { siteGroupTrail } from '../../lib/trails'
import { type DeviceRoleGroup, deviceGroupHref } from '../devices/links'
import { useSitePages } from '../integrations/cards'
import { SiteTree } from './overview'

/** Address as "street" over "postcode city", or a dash when empty. */
function SiteAddress(props: {
	street?: string | null
	postcode?: string | null
	city?: string | null
}): JSX.Element {
	const place = (): string => [props.postcode, props.city].filter(Boolean).join(' ')
	return (
		<Show when={props.street || place()} fallback="—">
			{props.street}
			<Show when={props.street && place()}>
				<br />
			</Show>
			{place()}
		</Show>
	)
}

/**
 * /sites/:id — site detail: header with description, a strip of rack/PC/
 * server/network device/other device/location counts linking their lists,
 * and the spec sheet (general, locations with their floor plans, comments)
 * beside the images.
 */
export function SiteDetailPage(props: { id: number }): JSX.Element {
	const [error, setError] = createSignal<string | null>(null)
	const [printing, setPrinting] = createSignal<ExportTemplate | null>(null)
	const id = (): number => props.id
	const [site] = createRecord(id, fetch_site, setError)
	const [counts] = createRecord(id, fetch_site_counts, setError)
	const tenantId = (): number | null | undefined => site()?.tenant_id
	const groupId = (): number | null | undefined => site()?.site_group_id
	const [tenant] = createRecord(tenantId, fetch_tenant, setError)
	const trail = createDerived(() => groupId() ?? null, siteGroupTrail)
	const [locations] = createRowsFor(
		id,
		(key: number) => fetch_locations({ site: [key] }),
		setError,
	)
	// The site's own plan and those of its locations.
	const [plans] = createRowsFor(
		id,
		(key: number) => fetch_drawings({ site: key, sort: 'owner', limit: 200 }),
		setError,
	)

	const [templates] = createRows(fetch_all_document_templates)
	const printable = (): ExportTemplate[] =>
		(templates() ?? []).filter(
			(template: ExportTemplate) => templateNeeds(template.sections).site,
		)

	const images = createOwnerImages({ site_id: props.id }, setError)
	const externalPages = useSitePages(id, tenantId)

	/** The site's active devices of a role group. */
	const devicesHref = (roleGroup: DeviceRoleGroup, roles: number[]): string =>
		deviceGroupHref(`site=${props.id}&kind=device`, roleGroup, roles)
	const stats = (): DetailStat[] => {
		const c = counts()
		if (!c) {
			return []
		}
		return [
			{
				key: 'racks',
				count: c.racks,
				noun: 'entity.rack',
				icon: IconStack3,
				href: `/racks?site=${props.id}`,
			},
			{
				key: 'pcs',
				count: c.pcs,
				noun: 'tenant.pcs',
				icon: IconDeviceDesktop,
				href: devicesHref('pc', c.device_roles.pc),
			},
			{
				key: 'servers',
				count: c.servers,
				noun: 'site.servers',
				icon: IconServer,
				href: devicesHref('server', c.device_roles.server),
			},
			{
				key: 'network-devices',
				count: c.network_devices,
				noun: 'tenant.networkComponents',
				icon: IconNetwork,
				href: devicesHref('network', c.device_roles.network),
			},
			{
				key: 'other-devices',
				count: c.other_devices,
				noun: 'tenant.otherDevices',
				icon: IconDevices,
				href: devicesHref('other', c.device_roles.other),
			},
			{
				key: 'locations',
				count: c.locations,
				noun: 'entity.location',
				icon: IconLocation,
				href: `/locations?site=${props.id}`,
			},
		]
	}

	const handleDelete = useDetailDelete({
		noun: 'noun.site',
		name: () => site()?.name,
		id: props.id,
		remove: delete_site,
		setError,
		listRoute: '/sites',
	})

	return (
		<div>
			<DetailShell
				name={site()?.name}
				crumbs={trail()}
				record={site}
				loadingText={t('site.loadingOne')}
				emptyText={t('site.notFound')}
			>
				<DetailHeader
					name={site()?.name}
					editHref={`/sites/${props.id}/edit`}
					onDelete={handleDelete}
					dropdowns={
						tenantId() === undefined ? [] : [exportDropdown(printable(), setPrinting)]
					}
				/>
				<Show when={printing()} keyed>
					{(template: ExportTemplate) => (
						<DocumentExportDialog
							template={template}
							tenantId={site()?.tenant_id}
							siteId={props.id}
							subject={site()?.name}
							on_close={() => setPrinting(null)}
						/>
					)}
				</Show>
				<DetailSubtitle description={site()?.description} externalPages={externalPages()} />
				<DetailStats label={t('site.related')} stats={stats()} />

				<div class="detail-overview">
					<section class="spec-sheet stacked" aria-label={t('site.details')}>
						<section>
							<h4>{t('site.section.general')}</h4>
							<dl>
								<dt>{tp('entity.tenant', 1)}</dt>
								<dd>
									<RecordLink id={tenantId()} record={tenant} base="/tenants" />
								</dd>
								<dt>{t('site.physicalAddress')}</dt>
								<dd>
									<SiteAddress
										street={site()?.physical_street}
										postcode={site()?.physical_postcode}
										city={site()?.physical_city}
									/>
								</dd>
								<dt>{t('site.shippingAddress')}</dt>
								<dd>
									<SiteAddress
										street={site()?.shipping_street}
										postcode={site()?.shipping_postcode}
										city={site()?.shipping_city}
									/>
								</dd>
							</dl>
						</section>
						<section>
							<h4>{t('site.section.locations')}</h4>
							<SiteTree
								siteId={props.id}
								name={site()?.name}
								group={trail()?.[0]}
								plans={plans() ?? []}
								locations={locations() ?? []}
								onError={setError}
							/>
						</section>
						<SpecSheetComments text={site()?.comments} />
					</section>
					<div>
						<AttachmentsSection id="site-attachments" images={images} />
					</div>
				</div>
			</DetailShell>

			<InlineError message={error()} />
		</div>
	)
}
