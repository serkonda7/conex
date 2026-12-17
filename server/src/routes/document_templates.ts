import {
	DocumentTemplateCreateSchema,
	DocumentTemplateListQuerySchema,
	DocumentTemplateUpdateSchema,
	EntityParamsSchema,
} from 'shared/src/schemas'
import {
	createDocumentTemplate,
	deleteDocumentTemplate,
	getDocumentTemplate,
	listDocumentTemplates,
	updateDocumentTemplate,
} from '../db/document_templates'
import { makeCatalogApp } from './crud'

/**
 * Document templates are catalog data like the service catalog: readable by
 * every authenticated user, written only by global editors.
 */
export const documentTemplatesApp = makeCatalogApp({
	listQuerySchema: DocumentTemplateListQuerySchema,
	createSchema: DocumentTemplateCreateSchema,
	updateSchema: DocumentTemplateUpdateSchema,
	paramSchema: EntityParamsSchema,
	list: listDocumentTemplates,
	create: createDocumentTemplate,
	get: getDocumentTemplate,
	update: updateDocumentTemplate,
	remove: deleteDocumentTemplate,
})
