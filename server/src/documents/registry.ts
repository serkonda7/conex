/** Document kinds: what builds each one, its options and who may request it. */
import type { Result } from 'better-result'
import {
	type DocumentKind,
	type DocumentModel,
	type DocumentOptions,
	DocumentOptionsSchema,
	MspReportOptionsSchema,
	SiteDocOptionsSchema,
} from 'shared/src/documents'
import type * as v from 'valibot'
import { deviceTenant, locationTenant, rackTenant, siteTenant } from '../db/owners'
import type { CurrentUser, Permission } from '../types'
import { buildBackupPlan } from './builders/backup_plan'
import { buildBcmConcept } from './builders/bcm_concept'
import { buildMspReport } from './builders/msp_report'
import { buildPanelSheet } from './builders/panel_sheet'
import { buildRackSheet } from './builders/rack_sheet'
import { buildRoomSheet } from './builders/room_sheet'
import { buildSiteDoc } from './builders/site_doc'

export interface BuildContext {
	/** The requester's tenant scope, `undefined` when global. */
	scope: readonly number[] | undefined
	/** The requester, for authorship. */
	user: Pick<CurrentUser, 'username' | 'employee_id'>
	/** The requester holds `changelog.view`: documents may list changes. */
	changes: boolean
	/** Holds `tickets.create`, the permission to read a tenant's tickets. */
	tickets: boolean
	/** Holds `billing.manage` on a global account. */
	billing: boolean
	/** Holds `integrations.write`: documents may show sync errors. */
	integrations: boolean
}

export interface DocumentDefinition {
	/** Validates the request's query; extend `DocumentOptionsSchema` for more options. */
	options: v.GenericSchema<unknown, DocumentOptions>
	permission: Permission
	/** Tenant of the documented object for the scope gate, `undefined` when missing. */
	tenant: (id: number) => Promise<number | null | undefined>
	// Method syntax: a builder may take its kind's own options type.
	build(
		id: number,
		options: DocumentOptions,
		context: BuildContext,
	): Promise<Result<DocumentModel, Error>>
}

export const DOCUMENTS: Record<DocumentKind, DocumentDefinition> = {
	rack_sheet: {
		options: DocumentOptionsSchema,
		permission: 'view',
		tenant: rackTenant,
		build: buildRackSheet,
	},
	site_doc: {
		options: SiteDocOptionsSchema,
		permission: 'view',
		tenant: siteTenant,
		build: buildSiteDoc,
	},
	room_sheet: {
		options: DocumentOptionsSchema,
		permission: 'view',
		tenant: locationTenant,
		build: buildRoomSheet,
	},
	panel_sheet: {
		options: DocumentOptionsSchema,
		permission: 'view',
		tenant: deviceTenant,
		build: buildPanelSheet,
	},
	msp_report: {
		options: MspReportOptionsSchema,
		permission: 'view',
		// The documented object is the tenant itself.
		tenant: async (id: number): Promise<number> => id,
		build: buildMspReport,
	},
	backup_plan: {
		options: DocumentOptionsSchema,
		permission: 'view',
		tenant: async (id: number): Promise<number> => id,
		build: buildBackupPlan,
	},
	bcm_concept: {
		options: DocumentOptionsSchema,
		permission: 'view',
		tenant: async (id: number): Promise<number> => id,
		build: buildBcmConcept,
	},
}
