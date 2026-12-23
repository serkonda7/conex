/** Document kinds: what builds each one, its options and who may request it. */
import type { Result } from 'better-result'
import {
	type DocumentKind,
	type DocumentModel,
	type DocumentOptions,
	TemplateDocOptionsSchema,
} from 'shared/src/documents'
import type * as v from 'valibot'
import type { CurrentUser, Permission } from '../types'
import { buildTemplateDoc } from './builders/template_doc'

export interface BuildContext {
	/** The requester's tenant scope, `undefined` when global. */
	scope: readonly number[] | undefined
	/** The requester, for authorship. */
	user: Pick<CurrentUser, 'username' | 'employee_id'>
	/** The requester holds `changelog.view`: documents may list changes. */
	changes: boolean
	/** Holds `tickets.write`, the permission to read a tenant's tickets. */
	tickets: boolean
	/** Holds `billing.manage` on a global account. */
	billing: boolean
	/** Holds `integrations.write`: documents may show sync errors. */
	integrations: boolean
	/** Live preview, built every few seconds: slow external data may be minutes old. */
	preview: boolean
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
	template_doc: {
		options: TemplateDocOptionsSchema,
		permission: 'view',
		// The documented object is the tenant; the template comes with the options.
		tenant: async (id: number): Promise<number> => id,
		build: buildTemplateDoc,
	},
}
