import {
	ContactRoleCreateSchema,
	ContactRoleListQuerySchema,
	ContactRoleUpdateSchema,
	EntityParamsSchema,
} from 'shared/src/schemas'
import {
	createContactRole,
	deleteContactRole,
	getContactRole,
	listContactRoles,
	updateContactRole,
} from '../db/contacts'
import { makeCatalogApp } from './crud'

/**
 * Roles of tenant contact persons: shared catalog data (no tenant column),
 * readable by every authenticated user, writable only by global editors.
 */
export const contactRolesApp = makeCatalogApp({
	listQuerySchema: ContactRoleListQuerySchema,
	createSchema: ContactRoleCreateSchema,
	updateSchema: ContactRoleUpdateSchema,
	paramSchema: EntityParamsSchema,
	list: listContactRoles,
	create: createContactRole,
	get: getContactRole,
	update: updateContactRole,
	remove: deleteContactRole,
})
