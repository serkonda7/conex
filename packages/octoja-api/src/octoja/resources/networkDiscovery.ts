import type { Client } from '../../generated/client/types.gen'
import {
	deleteCustomersByCustomeridDiscoveredDevices,
	deleteCustomersByCustomeridDiscoveredDevicesByDeviceid,
	getCustomersByCustomeridDiscoveredDevices,
	getCustomersByCustomeridDiscoveredDevicesScanners,
	getCustomersByCustomeridDiscoveredDevicesScanStatus,
	postCustomersByCustomeridDiscoveredDevicesByDeviceidRestore,
	postCustomersByCustomeridDiscoveredDevicesDismiss,
	postCustomersByCustomeridDiscoveredDevicesMonitor,
	postCustomersByCustomeridDiscoveredDevicesScan,
} from '../../generated/sdk.gen'
import type {
	DeleteCustomersByCustomeridDiscoveredDevicesData,
	GetCustomersByCustomeridDiscoveredDevicesData,
	GetCustomersByCustomeridDiscoveredDevicesResponse,
	GetCustomersByCustomeridDiscoveredDevicesScannersData,
	GetCustomersByCustomeridDiscoveredDevicesScannersResponse,
	GetCustomersByCustomeridDiscoveredDevicesScanStatusResponse,
	PostCustomersByCustomeridDiscoveredDevicesDismissData,
	PostCustomersByCustomeridDiscoveredDevicesMonitorData,
	PostCustomersByCustomeridDiscoveredDevicesScanData,
} from '../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../shared/result'

export type ListDiscoveredDevicesQuery = GetCustomersByCustomeridDiscoveredDevicesData['query']
export type ClearDiscoveredDevicesQuery = DeleteCustomersByCustomeridDiscoveredDevicesData['query']
export type DismissDiscoveredDevicesBody =
	PostCustomersByCustomeridDiscoveredDevicesDismissData['body']
export type ScannersQuery = GetCustomersByCustomeridDiscoveredDevicesScannersData['query']
export type MonitorDiscoveredDevicesBody =
	PostCustomersByCustomeridDiscoveredDevicesMonitorData['body']
export type ScanDiscoveredDevicesQuery = PostCustomersByCustomeridDiscoveredDevicesScanData['query']

/**
 * Network discovery: list, scan, monitor, dismiss and restore discovered devices
 * for a customer, plus scanner and scan-status lookups.
 */
export function createNetworkDiscoveryResource(client: Client) {
	return {
		/**
		 * List the devices discovered for a customer.
		 */
		async list(
			customerId: string,
			query?: ListDiscoveredDevicesQuery,
		): Promise<OctojaResult<GetCustomersByCustomeridDiscoveredDevicesResponse>> {
			return toResult(
				getCustomersByCustomeridDiscoveredDevices({
					path: { customerId },
					query,
					client,
				}),
				'octoja.networkDiscovery.list',
			)
		},
		/**
		 * Delete all discovered devices for a customer.
		 */
		async removeAll(
			customerId: string,
			query?: ClearDiscoveredDevicesQuery,
		): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteCustomersByCustomeridDiscoveredDevices({
					path: { customerId },
					query,
					client,
				}),
				'octoja.networkDiscovery.removeAll',
			)
		},
		/**
		 * Delete the discovered device identified by `deviceId` for a customer.
		 */
		async remove(customerId: string, deviceId: string): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteCustomersByCustomeridDiscoveredDevicesByDeviceid({
					path: { customerId, deviceId },
					client,
				}),
				'octoja.networkDiscovery.remove',
			)
		},
		/**
		 * Dismiss the discovered devices specified in the request.
		 */
		async dismiss(
			customerId: string,
			body: DismissDiscoveredDevicesBody,
		): Promise<OctojaResult<void>> {
			return toVoidResult(
				postCustomersByCustomeridDiscoveredDevicesDismiss({
					path: { customerId },
					body,
					client,
				}),
				'octoja.networkDiscovery.dismiss',
			)
		},
		/**
		 * Scan-status of the discovery scanners for a customer.
		 */
		async scanStatus(
			customerId: string,
		): Promise<OctojaResult<GetCustomersByCustomeridDiscoveredDevicesScanStatusResponse>> {
			return toResult(
				getCustomersByCustomeridDiscoveredDevicesScanStatus({
					path: { customerId },
					client,
				}),
				'octoja.networkDiscovery.scanStatus',
			)
		},
		/**
		 * List the configured discovery scanners for a customer.
		 */
		async scanners(
			customerId: string,
			query?: ScannersQuery,
		): Promise<OctojaResult<GetCustomersByCustomeridDiscoveredDevicesScannersResponse>> {
			return toResult(
				getCustomersByCustomeridDiscoveredDevicesScanners({
					path: { customerId },
					query,
					client,
				}),
				'octoja.networkDiscovery.scanners',
			)
		},
		/**
		 * Start monitoring the discovered devices specified in the request.
		 */
		async monitor(
			customerId: string,
			body: MonitorDiscoveredDevicesBody,
		): Promise<OctojaResult<void>> {
			return toVoidResult(
				postCustomersByCustomeridDiscoveredDevicesMonitor({
					path: { customerId },
					body,
					client,
				}),
				'octoja.networkDiscovery.monitor',
			)
		},
		/**
		 * Restore a previously dismissed discovered device.
		 */
		async restore(customerId: string, deviceId: string): Promise<OctojaResult<void>> {
			return toVoidResult(
				postCustomersByCustomeridDiscoveredDevicesByDeviceidRestore({
					path: { customerId, deviceId },
					client,
				}),
				'octoja.networkDiscovery.restore',
			)
		},
		/**
		 * Trigger a network discovery scan for a customer.
		 */
		async scan(
			customerId: string,
			query?: ScanDiscoveredDevicesQuery,
		): Promise<OctojaResult<void>> {
			return toVoidResult(
				postCustomersByCustomeridDiscoveredDevicesScan({
					path: { customerId },
					query,
					client,
				}),
				'octoja.networkDiscovery.scan',
			)
		},
	}
}

export type NetworkDiscoveryResource = ReturnType<typeof createNetworkDiscoveryResource>
