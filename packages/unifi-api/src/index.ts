export * from './generated'
export { client } from './generated/client.gen'
export { UnifiApiError } from './shared/errors'
export type { Page } from './shared/pagination'
export type { UnifiResult } from './shared/result'
export type {
	ConnectorMethod,
	ConnectorRequestOptions,
	ConnectorResource,
	CreateUnifiClientOptions,
	Device,
	DevicesResource,
	GetIspMetricsOptions,
	Host,
	HostDetails,
	HostDevices,
	HostsResource,
	IspMetrics,
	IspMetricsDuration,
	IspMetricsInterval,
	IspMetricsQueryResult,
	IspMetricsResource,
	ListDevicesOptions,
	ListHostsOptions,
	ListSitesOptions,
	QueryIspMetricsSite,
	SdWanConfig,
	SdWanConfigStatus,
	SdWanConfigSummary,
	SdWanResource,
	Site,
	SitesResource,
} from './site-manager/index'
export { createUnifiClient, UnifiClient } from './site-manager/index'
