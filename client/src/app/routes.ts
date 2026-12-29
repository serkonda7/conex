/**
 * Route table: one entry per top-level URL section. The route parser, the
 * page switch, the sidebar and the document titles are all derived from it,
 * so a new entity only needs a row here.
 *
 * URL shape per section: `/<path>` (list), `/<path>/add`, `/<path>/import`,
 * `/<path>/:id` (detail) and `/<path>/:id/edit`. A kind without a page
 * resolves to not-found. A `path` may span several segments
 * (`devices/vm`); the longest matching section wins.
 */
import {
	IconBell,
	IconBuildingFactory2,
	IconBuildingSkyscraper,
	IconCpu,
	IconDevices,
	IconFiles,
	IconFilter,
	IconFlag,
	IconFolder,
	IconHeartbeat,
	IconHistory,
	IconKey,
	IconLayoutColumns,
	IconLayoutDashboard,
	IconListDetails,
	IconLocation,
	IconMapPin,
	IconNetwork,
	IconPackages,
	IconPlugConnected,
	IconReceipt2,
	IconSettings,
	IconShieldLock,
	IconStack3,
	IconStopwatch,
	IconTag,
	IconTags,
	IconTemplate,
	IconTopologyRing3,
	IconUser,
	IconUserCog,
	IconUsers,
	IconWifi,
} from '@tabler/icons-solidjs'
import type { Permission, SessionUser } from 'shared/src/types'
import { type Component, lazy } from 'solid-js'
import { t, tp } from '../i18n'
import { type Crumb, pageMetaFor, parseId, routeSegments } from '../lib/router'
import { can } from '../lib/session'
import { homePath } from '../lib/tenant_context'
import { DashboardPage } from '../pages/dashboard/view'

/** User docs hosted on GitHub Pages (`docs/`). */
const DOCS_URL = 'https://serkonda7.github.io/conex/'

/**
 * Loads a page module on first render, so each page (and its heavy
 * dependencies, e.g. the floorplan editor or the markdown renderer) ships as
 * its own chunk. Kept module-level: the route match compares page identity.
 */
function lazyPage<P extends object>(load: () => Promise<Component<P>>): Component<P> {
	return lazy(async () => ({ default: await load() }))
}

const ApiTokenAddPage = lazyPage(() =>
	import('../pages/api_tokens/add').then((m) => m.ApiTokenAddPage),
)
const ApiTokensPage = lazyPage(() =>
	import('../pages/api_tokens/list').then((m) => m.ApiTokensPage),
)
const AuditLogPage = lazyPage(() => import('../pages/audit_log/list').then((m) => m.AuditLogPage))
const BillingPage = lazyPage(() => import('../pages/billing/view').then((m) => m.BillingPage))
const ChangeDetailPage = lazyPage(() =>
	import('../pages/changelog/detail').then((m) => m.ChangeDetailPage),
)
const NotificationsPage = lazyPage(() =>
	import('../pages/notifications/list').then((m) => m.NotificationsPage),
)
const NotificationDetailPage = lazyPage(() =>
	import('../pages/notifications/detail').then((m) => m.NotificationDetailPage),
)
const ChangelogPage = lazyPage(() => import('../pages/changelog/list').then((m) => m.ChangelogPage))
const DocumentTemplatesPage = lazyPage(() =>
	import('../pages/document_templates/list').then((m) => m.DocumentTemplatesPage),
)
const DocumentTemplateDetailPage = lazyPage(() =>
	import('../pages/document_templates/detail').then((m) => m.DocumentTemplateDetailPage),
)
const DocumentTemplateAddPage = lazyPage(() =>
	import('../pages/document_templates/form').then((m) => m.DocumentTemplateAddPage),
)
const DocumentTemplateEditPage = lazyPage(() =>
	import('../pages/document_templates/form').then((m) => m.DocumentTemplateEditPage),
)
const DeviceTypeDetailPage = lazyPage(() =>
	import('../pages/device_types/detail').then((m) => m.DeviceTypeDetailPage),
)
const DeviceTypeEditPage = lazyPage(() =>
	import('../pages/device_types/form').then((m) => m.DeviceTypeEditPage),
)
const DeviceTypeImportPage = lazyPage(() =>
	import('../pages/device_types/import').then((m) => m.DeviceTypeImportPage),
)
const DeviceTypesPage = lazyPage(() =>
	import('../pages/device_types/list').then((m) => m.DeviceTypesPage),
)
const DeviceRoleDetailPage = lazyPage(() =>
	import('../pages/device-roles/detail').then((m) => m.DeviceRoleDetailPage),
)
const DeviceRoleAddPage = lazyPage(() =>
	import('../pages/device-roles/form').then((m) => m.DeviceRoleAddPage),
)
const DeviceRoleEditPage = lazyPage(() =>
	import('../pages/device-roles/form').then((m) => m.DeviceRoleEditPage),
)
const DeviceRolesPage = lazyPage(() =>
	import('../pages/device-roles/list').then((m) => m.DeviceRolesPage),
)
const DeviceAddPage = lazyPage(() => import('../pages/devices/add').then((m) => m.DeviceAddPage))
const DeviceDetailPage = lazyPage(() =>
	import('../pages/devices/detail').then((m) => m.DeviceDetailPage),
)
const DeviceLabelRedirect = lazyPage(() =>
	import('../pages/devices/label_redirect').then((m) => m.DeviceLabelRedirect),
)
const DeviceEditPage = lazyPage(() => import('../pages/devices/edit').then((m) => m.DeviceEditPage))
const DevicesPage = lazyPage(() => import('../pages/devices/list').then((m) => m.DevicesPage))
const VirtualMachineDetailPage = lazyPage(() =>
	import('../pages/devices/vm_detail').then((m) => m.VirtualMachineDetailPage),
)
const VirtualMachineAddPage = lazyPage(() =>
	import('../pages/devices/vm_form').then((m) => m.VirtualMachineAddPage),
)
const VirtualMachineEditPage = lazyPage(() =>
	import('../pages/devices/vm_form').then((m) => m.VirtualMachineEditPage),
)
const EmployeeDetailPage = lazyPage(() =>
	import('../pages/employees/detail').then((m) => m.EmployeeDetailPage),
)
const EmployeeAddPage = lazyPage(() =>
	import('../pages/employees/form').then((m) => m.EmployeeAddPage),
)
const EmployeeEditPage = lazyPage(() =>
	import('../pages/employees/form').then((m) => m.EmployeeEditPage),
)
const EmployeesPage = lazyPage(() => import('../pages/employees/list').then((m) => m.EmployeesPage))
const FloorplanDetailPage = lazyPage(() =>
	import('../pages/floorplans/detail').then((m) => m.FloorplanDetailPage),
)
const GlobalSettingsPage = lazyPage(() =>
	import('../pages/global_settings/view').then((m) => m.GlobalSettingsPage),
)
const HealthPage = lazyPage(() => import('../pages/health/view').then((m) => m.HealthPage))
const IntegrationAddPage = lazyPage(() =>
	import('../pages/integrations/add').then((m) => m.IntegrationAddPage),
)
const TerraPage = lazyPage(() => import('../pages/integrations/terra').then((m) => m.TerraPage))
const CalendarSyncDetailPage = lazyPage(() =>
	import('../pages/integrations/calendar_sync').then((m) => m.CalendarSyncDetailPage),
)
const IntegrationDetailPage = lazyPage(() =>
	import('../pages/integrations/detail').then((m) => m.IntegrationDetailPage),
)
const ConnectionsPage = lazyPage(() =>
	import('../pages/integrations/list').then((m) => m.ConnectionsPage),
)
const IntegrationsWorkspacePage = lazyPage(() =>
	import('../pages/integrations/workspace').then((m) => m.IntegrationsWorkspacePage),
)
const MatchingRedirect = lazyPage(() =>
	import('../pages/integrations/legacy_redirect').then((m) => m.MatchingRedirect),
)
const ReportRedirect = lazyPage(() =>
	import('../pages/integrations/legacy_redirect').then((m) => m.ReportRedirect),
)
const LocationAddPage = lazyPage(() =>
	import('../pages/locations/add').then((m) => m.LocationAddPage),
)
const LocationDetailPage = lazyPage(() =>
	import('../pages/locations/detail').then((m) => m.LocationDetailPage),
)
const LocationEditPage = lazyPage(() =>
	import('../pages/locations/edit').then((m) => m.LocationEditPage),
)
const LocationsPage = lazyPage(() => import('../pages/locations/list').then((m) => m.LocationsPage))
const ManagedBundleDetailPage = lazyPage(() =>
	import('../pages/managed-bundles/detail').then((m) => m.ManagedBundleDetailPage),
)
const ManagedBundleAddPage = lazyPage(() =>
	import('../pages/managed-bundles/form').then((m) => m.ManagedBundleAddPage),
)
const ManagedBundleEditPage = lazyPage(() =>
	import('../pages/managed-bundles/form').then((m) => m.ManagedBundleEditPage),
)
const ManagedBundlesPage = lazyPage(() =>
	import('../pages/managed-bundles/list').then((m) => m.ManagedBundlesPage),
)
const ManufacturerDetailPage = lazyPage(() =>
	import('../pages/manufacturers/detail').then((m) => m.ManufacturerDetailPage),
)
const ManufacturerAddPage = lazyPage(() =>
	import('../pages/manufacturers/form').then((m) => m.ManufacturerAddPage),
)
const ManufacturerEditPage = lazyPage(() =>
	import('../pages/manufacturers/form').then((m) => m.ManufacturerEditPage),
)
const ManufacturersPage = lazyPage(() =>
	import('../pages/manufacturers/list').then((m) => m.ManufacturersPage),
)
const PriorityDetailPage = lazyPage(() =>
	import('../pages/priorities/detail').then((m) => m.PriorityDetailPage),
)
const PriorityAddPage = lazyPage(() =>
	import('../pages/priorities/form').then((m) => m.PriorityAddPage),
)
const PriorityEditPage = lazyPage(() =>
	import('../pages/priorities/form').then((m) => m.PriorityEditPage),
)
const PrioritiesPage = lazyPage(() =>
	import('../pages/priorities/list').then((m) => m.PrioritiesPage),
)
const RackTypeDetailPage = lazyPage(() =>
	import('../pages/rack_types/detail').then((m) => m.RackTypeDetailPage),
)
const RackTypeAddPage = lazyPage(() =>
	import('../pages/rack_types/form').then((m) => m.RackTypeAddPage),
)
const RackTypeEditPage = lazyPage(() =>
	import('../pages/rack_types/form').then((m) => m.RackTypeEditPage),
)
const RackTypesPage = lazyPage(() =>
	import('../pages/rack_types/list').then((m) => m.RackTypesPage),
)
const RackAddPage = lazyPage(() => import('../pages/racks/add').then((m) => m.RackAddPage))
const RackDetailPage = lazyPage(() => import('../pages/racks/detail').then((m) => m.RackDetailPage))
const RackEditPage = lazyPage(() => import('../pages/racks/edit').then((m) => m.RackEditPage))
const RacksPage = lazyPage(() => import('../pages/racks/list').then((m) => m.RacksPage))
const OutletsPage = lazyPage(() => import('../pages/outlets/list').then((m) => m.OutletsPage))
const RoleAddPage = lazyPage(() => import('../pages/roles/form').then((m) => m.RoleAddPage))
const RoleEditPage = lazyPage(() => import('../pages/roles/form').then((m) => m.RoleEditPage))
const RolesPage = lazyPage(() => import('../pages/roles/list').then((m) => m.RolesPage))
const SavedFiltersPage = lazyPage(() =>
	import('../pages/saved_filters/list').then((m) => m.SavedFiltersPage),
)
const SavedLayoutsPage = lazyPage(() =>
	import('../pages/saved_layouts/list').then((m) => m.SavedLayoutsPage),
)
const SettingsPage = lazyPage(() => import('../pages/settings/view').then((m) => m.SettingsPage))
const ServiceLevelDetailPage = lazyPage(() =>
	import('../pages/service-levels/detail').then((m) => m.ServiceLevelDetailPage),
)
const ServiceLevelAddPage = lazyPage(() =>
	import('../pages/service-levels/form').then((m) => m.ServiceLevelAddPage),
)
const ServiceLevelEditPage = lazyPage(() =>
	import('../pages/service-levels/form').then((m) => m.ServiceLevelEditPage),
)
const ServiceLevelsPage = lazyPage(() =>
	import('../pages/service-levels/list').then((m) => m.ServiceLevelsPage),
)
const ShelfAddPage = lazyPage(() => import('../pages/shelves/form').then((m) => m.ShelfAddPage))
const ShelfEditPage = lazyPage(() => import('../pages/shelves/form').then((m) => m.ShelfEditPage))
const SiteGroupDetailPage = lazyPage(() =>
	import('../pages/site_groups/detail').then((m) => m.SiteGroupDetailPage),
)
const SiteGroupAddPage = lazyPage(() =>
	import('../pages/site_groups/form').then((m) => m.SiteGroupAddPage),
)
const SiteGroupEditPage = lazyPage(() =>
	import('../pages/site_groups/form').then((m) => m.SiteGroupEditPage),
)
const SiteGroupsPage = lazyPage(() =>
	import('../pages/site_groups/list').then((m) => m.SiteGroupsPage),
)
const SiteDetailPage = lazyPage(() => import('../pages/sites/detail').then((m) => m.SiteDetailPage))
const SiteAddPage = lazyPage(() => import('../pages/sites/form').then((m) => m.SiteAddPage))
const SiteEditPage = lazyPage(() => import('../pages/sites/form').then((m) => m.SiteEditPage))
const SitesPage = lazyPage(() => import('../pages/sites/list').then((m) => m.SitesPage))
const TenantGroupDetailPage = lazyPage(() =>
	import('../pages/tenant_groups/detail').then((m) => m.TenantGroupDetailPage),
)
const TenantGroupAddPage = lazyPage(() =>
	import('../pages/tenant_groups/form').then((m) => m.TenantGroupAddPage),
)
const TenantGroupEditPage = lazyPage(() =>
	import('../pages/tenant_groups/form').then((m) => m.TenantGroupEditPage),
)
const TenantGroupsPage = lazyPage(() =>
	import('../pages/tenant_groups/list').then((m) => m.TenantGroupsPage),
)
const TenantDetailPage = lazyPage(() =>
	import('../pages/tenants/detail').then((m) => m.TenantDetailPage),
)
const TenantAddPage = lazyPage(() => import('../pages/tenants/form').then((m) => m.TenantAddPage))
const TenantEditPage = lazyPage(() => import('../pages/tenants/form').then((m) => m.TenantEditPage))
const TenantsPage = lazyPage(() => import('../pages/tenants/list').then((m) => m.TenantsPage))
const TicketAddPage = lazyPage(() => import('../pages/tickets/add').then((m) => m.TicketAddPage))
const TicketDetailPage = lazyPage(() =>
	import('../pages/tickets/detail').then((m) => m.TicketDetailPage),
)
const UserAddPage = lazyPage(() => import('../pages/users/add').then((m) => m.UserAddPage))
const UserEditPage = lazyPage(() => import('../pages/users/edit').then((m) => m.UserEditPage))
const UsersPage = lazyPage(() => import('../pages/users/list').then((m) => m.UsersPage))
const ClusterAddPage = lazyPage(() =>
	import('../pages/clusters/form').then((m) => m.ClusterAddPage),
)
const ClusterDetailPage = lazyPage(() =>
	import('../pages/clusters/detail').then((m) => m.ClusterDetailPage),
)
const ClusterEditPage = lazyPage(() =>
	import('../pages/clusters/form').then((m) => m.ClusterEditPage),
)
const ClustersPage = lazyPage(() => import('../pages/clusters/list').then((m) => m.ClustersPage))
const SubnetAddPage = lazyPage(() => import('../pages/subnets/form').then((m) => m.SubnetAddPage))
const SubnetDetailPage = lazyPage(() =>
	import('../pages/subnets/detail').then((m) => m.SubnetDetailPage),
)
const SubnetEditPage = lazyPage(() => import('../pages/subnets/form').then((m) => m.SubnetEditPage))
const SubnetsPage = lazyPage(() => import('../pages/subnets/list').then((m) => m.SubnetsPage))
const VlanAddPage = lazyPage(() => import('../pages/vlans/form').then((m) => m.VlanAddPage))
const VlanDetailPage = lazyPage(() => import('../pages/vlans/detail').then((m) => m.VlanDetailPage))
const VlanEditPage = lazyPage(() => import('../pages/vlans/form').then((m) => m.VlanEditPage))
const VlansPage = lazyPage(() => import('../pages/vlans/list').then((m) => m.VlansPage))
const WirelessNetworkAddPage = lazyPage(() =>
	import('../pages/wireless_networks/form').then((m) => m.WirelessNetworkAddPage),
)
const WirelessNetworkDetailPage = lazyPage(() =>
	import('../pages/wireless_networks/detail').then((m) => m.WirelessNetworkDetailPage),
)
const WirelessNetworkEditPage = lazyPage(() =>
	import('../pages/wireless_networks/form').then((m) => m.WirelessNetworkEditPage),
)
const WirelessNetworksPage = lazyPage(() =>
	import('../pages/wireless_networks/list').then((m) => m.WirelessNetworksPage),
)

export interface Section {
	/** Leading URL segment(s) (`/devices/…`, `/devices/vm/…`). */
	path: string
	/** Section whose list heads the breadcrumbs of a section without its own list, or of a sub-page. */
	parent?: string
	/** Localized entity name for document titles and the sidebar. */
	noun: (count: number) => string
	/** Sidebar label overriding the plural noun (e.g. a page that heads several tabbed lists). */
	navLabel?: () => string
	/** Sidebar icon; sections without one (or without a list) stay hidden. */
	icon?: Component<{ size?: number }>
	/** User docs page for the section, relative to the docs site (`racks.html#racktypen`). */
	docs?: string
	/** Permission needed to open the section (and see it in the sidebar); `null` = none. */
	permission: Permission | null
	/** Also needed for the add, import, detail and edit pages, when they need more than the list. */
	itemPermission?: Permission
	/** Routed but left out of the sidebar (reached another way). */
	hideInNav?: boolean
	/** No sidebar "+" shortcut (the add page is reached from the list). */
	hideAddInNav?: boolean
	list?: Component
	add?: Component
	import?: Component
	detail?: Component<{ id: number }>
	edit?: Component<{ id: number }>
}

/** Every routed section; the first one is the home page. Sidebar grouping lives in `sidebar.tsx`. */
export const SECTIONS: readonly Section[] = [
	{
		path: 'dashboard',
		noun: (): string => t('entity.dashboard'),
		permission: null,
		icon: IconLayoutDashboard,
		// Linked at the top of the sidebar, outside the groups.
		hideInNav: true,
		hideAddInNav: true,
		docs: 'tutorials/first-steps.html',
		list: DashboardPage,
	},
	{
		path: 'tenants',
		noun: (n: number): string => tp('entity.tenant', n),
		permission: 'view',
		icon: IconUsers,
		// Reached via the list button next to the top-bar tenant context.
		hideInNav: true,
		docs: 'tutorials/first-steps.html',
		list: TenantsPage,
		add: TenantAddPage,
		detail: TenantDetailPage,
		edit: TenantEditPage,
	},
	{
		// No list: floor plans are listed and created on their site's or
		// location's pages; breadcrumbs start at the sites.
		path: 'floorplans',
		parent: 'sites',
		noun: (n: number): string => tp('entity.floorplan', n),
		permission: 'view',
		docs: 'tutorials/site-setup.html#5-grundriss-zeichnen',
		detail: FloorplanDetailPage,
	},
	{
		path: 'employees',
		noun: (n: number): string => tp('entity.employee', n),
		permission: 'view',
		icon: IconUsers,
		docs: 'employees.html',
		list: EmployeesPage,
		add: EmployeeAddPage,
		detail: EmployeeDetailPage,
		edit: EmployeeEditPage,
	},
	{
		path: 'sites',
		noun: (n: number): string => tp('entity.site', n),
		permission: 'view',
		icon: IconMapPin,
		docs: 'tutorials/site-setup.html',
		list: SitesPage,
		add: SiteAddPage,
		detail: SiteDetailPage,
		edit: SiteEditPage,
	},
	{
		path: 'locations',
		noun: (n: number): string => tp('entity.location', n),
		permission: 'view',
		icon: IconLocation,
		docs: 'tutorials/site-setup.html',
		list: LocationsPage,
		add: LocationAddPage,
		detail: LocationDetailPage,
		edit: LocationEditPage,
	},
	{
		path: 'racks',
		noun: (n: number): string => tp('entity.rack', n),
		permission: 'view',
		icon: IconStack3,
		docs: 'tutorials/network.html',
		list: RacksPage,
		add: RackAddPage,
		detail: RackDetailPage,
		edit: RackEditPage,
	},
	{
		path: 'devices',
		noun: (n: number): string => tp('entity.device', n),
		permission: 'view',
		icon: IconDevices,
		docs: 'tutorials/network.html',
		list: DevicesPage,
		add: DeviceAddPage,
		detail: DeviceDetailPage,
		edit: DeviceEditPage,
	},
	{
		// QR code label link by device ID (`/d/123456`); opens the device page.
		path: 'd',
		parent: 'devices',
		noun: (n: number): string => tp('entity.device', n),
		permission: 'view',
		hideInNav: true,
		hideAddInNav: true,
		detail: DeviceLabelRedirect,
	},
	{
		// Read-only: outlets are edited on their patch panel.
		path: 'outlets',
		noun: (n: number): string => tp('entity.outlet', n),
		permission: 'view',
		icon: IconPlugConnected,
		hideAddInNav: true,
		list: OutletsPage,
	},
	{
		path: 'subnets',
		noun: (n: number): string => tp('entity.subnet', n),
		permission: 'view',
		icon: IconNetwork,
		docs: 'ip-addresses.html',
		list: SubnetsPage,
		add: SubnetAddPage,
		detail: SubnetDetailPage,
		edit: SubnetEditPage,
	},
	{
		path: 'vlans',
		noun: (n: number): string => tp('entity.vlan', n),
		permission: 'view',
		icon: IconTags,
		docs: 'ip-addresses.html',
		list: VlansPage,
		add: VlanAddPage,
		detail: VlanDetailPage,
		edit: VlanEditPage,
	},
	{
		path: 'wireless-networks',
		noun: (n: number): string => tp('entity.wirelessNetwork', n),
		permission: 'view',
		icon: IconWifi,
		list: WirelessNetworksPage,
		add: WirelessNetworkAddPage,
		detail: WirelessNetworkDetailPage,
		edit: WirelessNetworkEditPage,
	},
	{
		path: 'clusters',
		noun: (n: number): string => tp('entity.cluster', n),
		permission: 'view',
		icon: IconTopologyRing3,
		list: ClustersPage,
		add: ClusterAddPage,
		detail: ClusterDetailPage,
		edit: ClusterEditPage,
	},
	{
		// Virtual machines are listed in the devices table.
		path: 'devices/vm',
		parent: 'devices',
		noun: (n: number): string => tp('entity.virtualMachine', n),
		permission: 'view',
		hideInNav: true,
		add: VirtualMachineAddPage,
		detail: VirtualMachineDetailPage,
		edit: VirtualMachineEditPage,
	},
	{
		path: 'device-roles',
		noun: (n: number): string => tp('entity.deviceRole', n),
		permission: 'view',
		icon: IconTag,
		// A tab of the device types page.
		hideInNav: true,
		list: DeviceRolesPage,
		add: DeviceRoleAddPage,
		detail: DeviceRoleDetailPage,
		edit: DeviceRoleEditPage,
	},
	{
		path: 'rack-types',
		noun: (n: number): string => tp('entity.rackType', n),
		permission: 'view',
		icon: IconTemplate,
		// A tab of the device types page.
		hideInNav: true,
		list: RackTypesPage,
		add: RackTypeAddPage,
		detail: RackTypeDetailPage,
		edit: RackTypeEditPage,
	},
	{
		path: 'device-types',
		noun: (n: number): string => tp('entity.deviceType', n),
		permission: 'view',
		icon: IconCpu,
		list: DeviceTypesPage,
		// Created via the import page only; its nav shortcut replaces "+ Add".
		hideAddInNav: true,
		import: DeviceTypeImportPage,
		detail: DeviceTypeDetailPage,
		edit: DeviceTypeEditPage,
	},
	{
		path: 'manufacturers',
		noun: (n: number): string => tp('entity.manufacturer', n),
		permission: 'view',
		icon: IconBuildingFactory2,
		list: ManufacturersPage,
		add: ManufacturerAddPage,
		detail: ManufacturerDetailPage,
		edit: ManufacturerEditPage,
	},
	{
		path: 'managed-bundles',
		noun: (n: number): string => tp('entity.managedBundle', n),
		permission: 'view',
		navLabel: (): string => t('app.nav.managedService'),
		icon: IconPackages,
		list: ManagedBundlesPage,
		add: ManagedBundleAddPage,
		detail: ManagedBundleDetailPage,
		edit: ManagedBundleEditPage,
	},
	{
		path: 'service-levels',
		noun: (n: number): string => tp('entity.serviceLevel', n),
		permission: 'view',
		icon: IconStopwatch,
		hideInNav: true,
		list: ServiceLevelsPage,
		add: ServiceLevelAddPage,
		detail: ServiceLevelDetailPage,
		edit: ServiceLevelEditPage,
	},
	{
		path: 'priorities',
		noun: (n: number): string => tp('entity.priority', n),
		permission: 'view',
		icon: IconFlag,
		hideInNav: true,
		list: PrioritiesPage,
		add: PriorityAddPage,
		detail: PriorityDetailPage,
		edit: PriorityEditPage,
	},
	{
		path: 'tenant-groups',
		noun: (n: number): string => tp('entity.tenantGroup', n),
		permission: 'view',
		icon: IconBuildingSkyscraper,
		hideInNav: true,
		list: TenantGroupsPage,
		add: TenantGroupAddPage,
		detail: TenantGroupDetailPage,
		edit: TenantGroupEditPage,
	},
	{
		path: 'site-groups',
		noun: (n: number): string => tp('entity.siteGroup', n),
		permission: 'view',
		icon: IconFolder,
		hideInNav: true,
		list: SiteGroupsPage,
		add: SiteGroupAddPage,
		detail: SiteGroupDetailPage,
		edit: SiteGroupEditPage,
	},
	{
		path: 'shelves',
		noun: (n: number): string => tp('entity.shelf', n),
		permission: 'view',
		add: ShelfAddPage,
		edit: ShelfEditPage,
	},
	{
		path: 'integrations',
		noun: (n: number): string => tp('entity.integration', n),
		icon: IconPlugConnected,
		permission: 'integrations.write',
		// Setup and settings of the connections.
		itemPermission: 'integrations.manage',
		hideAddInNav: true,
		list: IntegrationsWorkspacePage,
		add: IntegrationAddPage,
		// Settings are a tab of the detail page (design decision 0006): no edit route.
		detail: IntegrationDetailPage,
	},
	{
		path: 'integrations/terra',
		parent: 'integrations',
		noun: (): string => t('module.backup'),
		permission: 'integrations.manage',
		hideInNav: true,
		list: TerraPage,
	},
	{
		// Detail page of the calendar sync (no id: there is only one), opened from its card.
		path: 'integrations/calendar-sync',
		parent: 'integrations',
		noun: (): string => t('calendarSync.title'),
		permission: 'integrations.manage',
		hideInNav: true,
		list: CalendarSyncDetailPage,
	},
	{
		// Setup and health of the integrations, opened from the integrations page.
		path: 'integrations/connections',
		parent: 'integrations',
		noun: (): string => t('integration.connections'),
		permission: 'integrations.manage',
		hideInNav: true,
		hideAddInNav: true,
		list: ConnectionsPage,
	},
	{
		// Former pages; bookmarks continue on the integrations page.
		path: 'integrations/matching',
		noun: (n: number): string => tp('entity.integration', n),
		permission: 'integrations.write',
		hideInNav: true,
		list: MatchingRedirect,
	},
	{
		path: 'integrations/report',
		noun: (n: number): string => tp('entity.integration', n),
		permission: 'integrations.write',
		hideInNav: true,
		list: ReportRedirect,
	},
	{
		// Reached from the top-bar ticket button and a tenant's open tickets.
		path: 'tickets',
		noun: (n: number): string => tp('entity.ticket', n),
		permission: 'tickets.write',
		hideInNav: true,
		add: TicketAddPage,
		detail: TicketDetailPage,
	},
	{
		path: 'users',
		noun: (n: number): string => tp('entity.user', n),
		icon: IconUser,
		navLabel: (): string => t('app.nav.usersRoles'),
		permission: 'users.manage',
		list: UsersPage,
		add: UserAddPage,
		edit: UserEditPage,
	},
	{
		path: 'roles',
		noun: (n: number): string => tp('entity.role', n),
		permission: 'users.manage',
		icon: IconShieldLock,
		// A tab of the users page.
		hideInNav: true,
		list: RolesPage,
		add: RoleAddPage,
		edit: RoleEditPage,
	},
	{
		path: 'api-tokens',
		noun: (n: number): string => tp('entity.apiToken', n),
		permission: 'users.manage',
		icon: IconKey,
		// A tab of the users page.
		hideInNav: true,
		docs: 'api-tokens.html',
		list: ApiTokensPage,
		add: ApiTokenAddPage,
	},
	{
		path: 'billing',
		noun: (): string => t('billing.title'),
		icon: IconReceipt2,
		permission: 'billing.read',
		hideAddInNav: true,
		list: BillingPage,
	},
	{
		path: 'document-templates',
		noun: (n: number): string => tp('entity.documentTemplate', n),
		icon: IconFiles,
		permission: 'view',
		hideAddInNav: true,
		docs: 'tutorials/documents.html',
		list: DocumentTemplatesPage,
		add: DocumentTemplateAddPage,
		detail: DocumentTemplateDetailPage,
		edit: DocumentTemplateEditPage,
	},
	{
		path: 'global-settings',
		noun: (): string => t('globalSettings.title'),
		icon: IconSettings,
		permission: 'settings.manage',
		hideAddInNav: true,
		list: GlobalSettingsPage,
	},
	{
		path: 'audit-log',
		noun: (n: number): string => tp('entity.auditLog', n),
		icon: IconHistory,
		permission: 'audit_log.view',
		hideAddInNav: true,
		list: AuditLogPage,
	},
	{
		path: 'changelog',
		noun: (): string => t('entity.changelog'),
		icon: IconListDetails,
		permission: 'changelog.view',
		hideAddInNav: true,
		list: ChangelogPage,
		detail: ChangeDetailPage,
	},
	{
		// Each notification names its own permission; reached by the top-bar bell.
		path: 'notifications',
		noun: (n: number): string => tp('entity.notification', n),
		icon: IconBell,
		permission: null,
		hideInNav: true,
		hideAddInNav: true,
		list: NotificationsPage,
		detail: NotificationDetailPage,
	},
	{
		// Server status and basic profiling.
		path: 'health',
		noun: (): string => t('health.title'),
		icon: IconHeartbeat,
		permission: 'settings.manage',
		hideAddInNav: true,
		list: HealthPage,
	},
	{
		// Filters are saved from each list's "Saved filters" tab.
		path: 'saved-filters',
		noun: (n: number): string => tp('entity.savedFilter', n),
		navLabel: (): string => t('app.nav.filtersLayouts'),
		icon: IconFilter,
		permission: null,
		hideAddInNav: true,
		docs: 'tutorials/lists.html',
		list: SavedFiltersPage,
	},
	{
		// Layouts are saved from the arrow beside each table's "Columns" button.
		// A tab of the saved filters page.
		path: 'saved-layouts',
		noun: (n: number): string => tp('entity.savedLayout', n),
		icon: IconLayoutColumns,
		permission: null,
		hideInNav: true,
		hideAddInNav: true,
		docs: 'tutorials/lists.html',
		list: SavedLayoutsPage,
	},
	{
		// Reached from the account button at the right end of the top bar.
		path: 'settings',
		noun: (): string => t('account.settings'),
		icon: IconUserCog,
		permission: null,
		hideInNav: true,
		hideAddInNav: true,
		list: SettingsPage,
	},
]

/** Section of a route plus the segments after its path; the bare root maps to the home section. */
function sectionMatch(raw: string): { section: Section; rest: string[] } | null {
	const segments = routeSegments(raw)
	if (segments.length === 0) {
		const home = SECTIONS[0]
		return home ? { section: home, rest: [] } : null
	}
	let best: { section: Section; rest: string[] } | null = null
	for (const section of SECTIONS) {
		const parts = section.path.split('/')
		const matches = parts.every((part, i) => segments[i] === part)
		if (matches && (best === null || parts.length > segments.length - best.rest.length)) {
			best = { section, rest: segments.slice(parts.length) }
		}
	}
	return best
}

/** Section a route belongs to; the bare root maps to the home section. */
export function routeSection(raw: string): Section | null {
	return sectionMatch(raw)?.section ?? null
}

type Page<P extends object = object> = Component<P> & { preload?: () => Promise<unknown> }

export type RouteMatch =
	| { kind: 'list' | 'add' | 'import'; section: Section; page: Page }
	| { kind: 'detail' | 'edit'; section: Section; page: Page<{ id: number }>; id: number }

/** True when the signed-in user may open the section. */
export function canOpenSection(section: Section): boolean {
	return section.permission === null || can(section.permission)
}

/**
 * True when the user may create entries in the section: inventory sections
 * need `edit`, admin sections their own permission.
 */
export function canAddInSection(section: Section): boolean {
	const permission = section.itemPermission ?? section.permission
	return permission === null || permission === 'view' ? can('edit') : can(permission)
}

/**
 * Resolves a route path to its page, or null for not-found (or not
 * permitted; `checkPermission: false` resolves the shape only, e.g. for
 * page labels).
 */
export function matchRoute(raw: string, checkPermission = true): RouteMatch | null {
	const matched = sectionMatch(raw)
	if (!matched || (checkPermission && !canOpenSection(matched.section))) {
		return null
	}
	const { section } = matched
	const [second, third, ...rest] = matched.rest
	if (rest.length > 0) {
		return null
	}
	if (second === undefined) {
		return section.list ? { kind: 'list', section, page: section.list } : null
	}
	if (checkPermission && section.itemPermission && !can(section.itemPermission)) {
		return null
	}
	if (third === undefined && (second === 'add' || second === 'import')) {
		const page = section[second]
		return page ? { kind: second, section, page } : null
	}
	const id = parseId(second)
	if (id === null) {
		return null
	}
	if (third === undefined) {
		return section.detail ? { kind: 'detail', section, page: section.detail, id } : null
	}
	if (third === 'edit') {
		return section.edit ? { kind: 'edit', section, page: section.edit, id } : null
	}
	return null
}

/** Warm just the page module. Solid retries a failed preload on render. */
export function preloadRoute(raw: string, user?: SessionUser): void {
	let match = matchRoute(raw, !user)
	if (user && match?.page === DashboardPage) {
		const ids = user.tenant_ids
		match = matchRoute(ids?.length === 1 ? `/tenants/${ids[0]}` : homePath(), false)
	}
	if (
		match &&
		(!user ||
			match.section.permission === null ||
			user.permissions.includes(match.section.permission))
	) {
		void match.page.preload?.().catch(() => undefined)
	}
}

/**
 * Short human label for the document title, derived from the route and the
 * name its page reported once loaded.
 */
export function pageTitle(raw: string): string {
	const matched = sectionMatch(raw)
	const name = pageMetaFor(raw)?.name
	if (!matched) {
		return routeSegments(raw)[0] ?? t('tab.page')
	}
	const { section } = matched
	const [second, third] = matched.rest
	if (second === 'add') {
		return t('tab.add', { entity: section.noun(1) })
	}
	if (second === 'import') {
		return t('tab.import', { entities: section.noun(2) })
	}
	if (second !== undefined && third === 'edit') {
		return name !== undefined
			? t('tab.editNamed', { name })
			: t('tab.edit', { entity: section.noun(1), id: second })
	}
	if (second !== undefined) {
		return name ?? t('tab.detail', { entity: section.noun(1), id: second })
	}
	return section.noun(2)
}

/**
 * Breadcrumb trail for a routed page: the section list, the ancestors the
 * page reported, then the page itself (`Devices › DC1 › Rack 03 ›
 * sw-core-01`). Edit forms end in `› name › Edit` and reuse the detail
 * page's ancestors when they were seen. Lists get no trail.
 */
export function routeCrumbs(raw: string, match: RouteMatch): Crumb[] {
	const { section } = match
	if (match.kind === 'list') {
		// A sub-page listed under another section's list (calendar sync technicians).
		const parent = SECTIONS.find((s) => s.path === section.parent)
		return parent?.list
			? [{ label: parent.noun(2), href: `/${parent.path}` }, { label: pageTitle(raw) }]
			: []
	}
	const meta = pageMetaFor(raw)
	const head = section.list ? section : SECTIONS.find((s) => s.path === section.parent)
	const trail: Crumb[] = head?.list ? [{ label: head.noun(2), href: `/${head.path}` }] : []
	if (match.kind === 'edit') {
		const detailPath = `/${section.path}/${match.id}`
		const detail = pageMetaFor(detailPath)
		const name = meta?.name ?? detail?.name ?? pageTitle(detailPath)
		return [
			...trail,
			...(meta?.crumbs ?? detail?.crumbs ?? []),
			{ label: name, href: section.detail ? detailPath : undefined },
			{ label: t('common.edit') },
		]
	}
	return [...trail, ...(meta?.crumbs ?? []), { label: pageTitle(raw) }]
}

/**
 * User docs for a routed page: the page's own report (e.g. per provider)
 * wins over its section's; null when there are none.
 */
export function routeDocs(raw: string): string | null {
	const docs = pageMetaFor(raw)?.docs ?? sectionMatch(raw)?.section.docs
	return docs === undefined ? null : `${DOCS_URL}${docs}`
}
