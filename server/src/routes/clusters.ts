import {
	ClusterCreateSchema,
	ClusterListQuerySchema,
	ClusterUpdateSchema,
	EntityParamsSchema,
} from 'shared/src/schemas'
import {
	createCluster,
	deleteCluster,
	getCluster,
	listClusters,
	updateCluster,
} from '../db/clusters'
import { makeTenantApp } from './crud'

/**
 * Clusters. Nodes must belong to the cluster's tenant (`planNodes`), so the
 * tenant gate covers them; nodes and VMs are listed by `GET /devices?cluster=`.
 */
export const clustersApp = makeTenantApp({
	listQuerySchema: ClusterListQuerySchema,
	createSchema: ClusterCreateSchema,
	updateSchema: ClusterUpdateSchema,
	paramSchema: EntityParamsSchema,
	list: listClusters,
	create: createCluster,
	get: getCluster,
	update: updateCluster,
	remove: deleteCluster,
})
