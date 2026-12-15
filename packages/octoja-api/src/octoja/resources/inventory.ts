import type { Client } from '../../generated/client/types.gen'
import {
	getInventoryDevices,
	getInventoryServerFeatures,
	getInventoryServices,
	getInventoryServicesInstallations,
	getInventoryServicesInstallationsExport,
	getInventorySoftware,
	getInventorySoftwareInstallations,
	getInventorySoftwareInstallationsExport,
	getInventoryTags,
	getInventoryTagsDevices,
	getInventoryTagsDevicesExport,
} from '../../generated/sdk.gen'
import type {
	GetInventoryDevicesData,
	GetInventoryDevicesResponse,
	GetInventoryServerFeaturesData,
	GetInventoryServerFeaturesResponse,
	GetInventoryServicesData,
	GetInventoryServicesInstallationsData,
	GetInventoryServicesInstallationsExportData,
	GetInventoryServicesInstallationsExportResponse,
	GetInventoryServicesInstallationsResponse,
	GetInventoryServicesResponse,
	GetInventorySoftwareData,
	GetInventorySoftwareInstallationsData,
	GetInventorySoftwareInstallationsExportData,
	GetInventorySoftwareInstallationsExportResponse,
	GetInventorySoftwareInstallationsResponse,
	GetInventorySoftwareResponse,
	GetInventoryTagsData,
	GetInventoryTagsDevicesData,
	GetInventoryTagsDevicesExportData,
	GetInventoryTagsDevicesExportResponse,
	GetInventoryTagsDevicesResponse,
	GetInventoryTagsResponse,
} from '../../generated/types.gen'
import { type OctojaResult, toResult } from '../../shared/result'

export type InventoryDevicesQuery = GetInventoryDevicesData['query']
export type ServerFeaturesQuery = GetInventoryServerFeaturesData['query']
export type InventoryServicesQuery = GetInventoryServicesData['query']
export type ServiceInstallationsQuery = GetInventoryServicesInstallationsData['query']
export type InventorySoftwareQuery = GetInventorySoftwareData['query']
export type SoftwareInstallationsQuery = GetInventorySoftwareInstallationsData['query']
export type ServiceInstallationsExportQuery = GetInventoryServicesInstallationsExportData['query']
export type SoftwareInstallationsExportQuery = GetInventorySoftwareInstallationsExportData['query']
export type TagDevicesExportQuery = GetInventoryTagsDevicesExportData['query']
export type TagDevicesQuery = GetInventoryTagsDevicesData['query']
export type InventoryTagsQuery = GetInventoryTagsData['query']

/**
 * Inventory: aggregated device, service, software, feature and tag inventories.
 */
export function createInventoryResource(client: Client) {
	return {
		/**
		 * List inventoried devices, optionally filtered by customer and device kind.
		 */
		async devices(
			query?: InventoryDevicesQuery,
		): Promise<OctojaResult<GetInventoryDevicesResponse>> {
			return toResult(getInventoryDevices({ query, client }), 'octoja.inventory.devices')
		},
		/**
		 * List the server features found in the inventory.
		 */
		async serverFeatures(
			query?: ServerFeaturesQuery,
		): Promise<OctojaResult<GetInventoryServerFeaturesResponse>> {
			return toResult(
				getInventoryServerFeatures({ query, client }),
				'octoja.inventory.serverFeatures',
			)
		},
		/**
		 * List the services found in the inventory.
		 */
		async services(
			query?: InventoryServicesQuery,
		): Promise<OctojaResult<GetInventoryServicesResponse>> {
			return toResult(getInventoryServices({ query, client }), 'octoja.inventory.services')
		},
		/**
		 * List service installations across inventoried devices.
		 */
		async serviceInstallations(
			query?: ServiceInstallationsQuery,
		): Promise<OctojaResult<GetInventoryServicesInstallationsResponse>> {
			return toResult(
				getInventoryServicesInstallations({ query, client }),
				'octoja.inventory.serviceInstallations',
			)
		},
		/**
		 * List the software found in the inventory.
		 */
		async software(
			query?: InventorySoftwareQuery,
		): Promise<OctojaResult<GetInventorySoftwareResponse>> {
			return toResult(getInventorySoftware({ query, client }), 'octoja.inventory.software')
		},
		/**
		 * List software installations across inventoried devices.
		 */
		async softwareInstallations(
			query?: SoftwareInstallationsQuery,
		): Promise<OctojaResult<GetInventorySoftwareInstallationsResponse>> {
			return toResult(
				getInventorySoftwareInstallations({ query, client }),
				'octoja.inventory.softwareInstallations',
			)
		},
		/**
		 * List devices carrying a given tag in the inventory.
		 */
		async tagDevices(
			query?: TagDevicesQuery,
		): Promise<OctojaResult<GetInventoryTagsDevicesResponse>> {
			return toResult(
				getInventoryTagsDevices({ query, client }),
				'octoja.inventory.tagDevices',
			)
		},
		/**
		 * Export service installations across inventoried devices.
		 */
		async serviceInstallationsExport(
			query?: ServiceInstallationsExportQuery,
		): Promise<OctojaResult<GetInventoryServicesInstallationsExportResponse>> {
			return toResult(
				getInventoryServicesInstallationsExport({ query, client }),
				'octoja.inventory.serviceInstallationsExport',
			)
		},
		/**
		 * Export software installations across inventoried devices.
		 */
		async softwareInstallationsExport(
			query?: SoftwareInstallationsExportQuery,
		): Promise<OctojaResult<GetInventorySoftwareInstallationsExportResponse>> {
			return toResult(
				getInventorySoftwareInstallationsExport({ query, client }),
				'octoja.inventory.softwareInstallationsExport',
			)
		},
		/**
		 * Export devices carrying tags in the inventory.
		 */
		async tagDevicesExport(
			query?: TagDevicesExportQuery,
		): Promise<OctojaResult<GetInventoryTagsDevicesExportResponse>> {
			return toResult(
				getInventoryTagsDevicesExport({ query, client }),
				'octoja.inventory.tagDevicesExport',
			)
		},
		/**
		 * List the tags found in the inventory.
		 */
		async tags(query?: InventoryTagsQuery): Promise<OctojaResult<GetInventoryTagsResponse>> {
			return toResult(getInventoryTags({ query, client }), 'octoja.inventory.tags')
		},
	}
}

export type InventoryResource = ReturnType<typeof createInventoryResource>
