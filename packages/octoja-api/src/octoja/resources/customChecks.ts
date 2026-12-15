import type { Client } from '../../generated/client/types.gen'
import {
	deleteCustomCheckRepositoryCredentialsById,
	deleteCustomChecksById,
	getCustomCheckRepositoryCredentials,
	getCustomChecks,
	getCustomChecksById,
	postCustomCheckRepositoryCredentials,
	postCustomChecks,
	postCustomChecksLayoutPreview,
	postCustomChecksSnmpConvertToScript,
	postCustomChecksSnmpPreviewSchema,
	postCustomChecksTextPreview,
	putCustomCheckRepositoryCredentialsById,
	putCustomChecksById,
} from '../../generated/sdk.gen'
import type {
	GetCustomCheckRepositoryCredentialsResponse,
	GetCustomChecksByIdResponse,
	GetCustomChecksData,
	GetCustomChecksResponse,
	PostCustomCheckRepositoryCredentialsData,
	PostCustomChecksData,
	PostCustomChecksLayoutPreviewData,
	PostCustomChecksLayoutPreviewResponse,
	PostCustomChecksResponse,
	PostCustomChecksSnmpConvertToScriptData,
	PostCustomChecksSnmpConvertToScriptResponse,
	PostCustomChecksSnmpPreviewSchemaData,
	PostCustomChecksSnmpPreviewSchemaResponse,
	PostCustomChecksTextPreviewData,
	PostCustomChecksTextPreviewResponse,
	PutCustomCheckRepositoryCredentialsByIdData,
	PutCustomChecksByIdData,
} from '../../generated/types.gen'
import { type OctojaResult, toResult, toVoidResult } from '../../shared/result'

export type ConvertSnmpToScriptBody = PostCustomChecksSnmpConvertToScriptData['body']
export type CreateCustomCheckBody = PostCustomChecksData['body']
export type CustomChecksListQuery = GetCustomChecksData['query']
export type CreateCustomCheckCredentialBody = PostCustomCheckRepositoryCredentialsData['body']
export type UpdateCustomCheckBody = PutCustomChecksByIdData['body']
export type UpdateCustomCheckCredentialBody = PutCustomCheckRepositoryCredentialsByIdData['body']
export type PreviewCustomCheckLayoutBody = PostCustomChecksLayoutPreviewData['body']
export type PreviewCustomCheckTextBody = PostCustomChecksTextPreviewData['body']
export type PreviewSnmpSchemaBody = PostCustomChecksSnmpPreviewSchemaData['body']

/**
 * Custom checks: check definitions, repository credentials and
 * layout/text/SNMP previews.
 */
export function createCustomChecksResource(client: Client) {
	return {
		/**
		 * Convert an SNMP check definition to a script.
		 */
		async snmpConvertToScript(
			body: ConvertSnmpToScriptBody,
		): Promise<OctojaResult<PostCustomChecksSnmpConvertToScriptResponse>> {
			return toResult(
				postCustomChecksSnmpConvertToScript({ body, client }),
				'octoja.customChecks.snmpConvertToScript',
			)
		},
		/**
		 * Create a new custom check.
		 */
		async create(body: CreateCustomCheckBody): Promise<OctojaResult<PostCustomChecksResponse>> {
			return toResult(postCustomChecks({ body, client }), 'octoja.customChecks.create')
		},
		/**
		 * List custom checks, optionally filtered by `checkId`.
		 */
		async list(query?: CustomChecksListQuery): Promise<OctojaResult<GetCustomChecksResponse>> {
			return toResult(getCustomChecks({ query, client }), 'octoja.customChecks.list')
		},
		/**
		 * Store credentials for a custom check repository.
		 */
		async createCredential(body: CreateCustomCheckCredentialBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				postCustomCheckRepositoryCredentials({ body, client }),
				'octoja.customChecks.createCredential',
			)
		},
		/**
		 * List configured custom check repository credentials.
		 */
		async credentials(): Promise<OctojaResult<GetCustomCheckRepositoryCredentialsResponse>> {
			return toResult(
				getCustomCheckRepositoryCredentials({ client }),
				'octoja.customChecks.credentials',
			)
		},
		/**
		 * Delete the custom check identified by `id`.
		 */
		async remove(id: string): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteCustomChecksById({ path: { id }, client }),
				'octoja.customChecks.remove',
			)
		},
		/**
		 * Read the custom check identified by `id`.
		 */
		async get(id: string): Promise<OctojaResult<GetCustomChecksByIdResponse>> {
			return toResult(
				getCustomChecksById({ path: { id }, client }),
				'octoja.customChecks.get',
			)
		},
		/**
		 * Replace the custom check identified by `id`.
		 */
		async update(id: string, body: UpdateCustomCheckBody): Promise<OctojaResult<void>> {
			return toVoidResult(
				putCustomChecksById({ path: { id }, body, client }),
				'octoja.customChecks.update',
			)
		},
		/**
		 * Delete repository credential `id`.
		 */
		async removeCredential(id: string): Promise<OctojaResult<void>> {
			return toVoidResult(
				deleteCustomCheckRepositoryCredentialsById({ path: { id }, client }),
				'octoja.customChecks.removeCredential',
			)
		},
		/**
		 * Replace repository credential `id`.
		 */
		async updateCredential(
			id: string,
			body: UpdateCustomCheckCredentialBody,
		): Promise<OctojaResult<void>> {
			return toVoidResult(
				putCustomCheckRepositoryCredentialsById({ path: { id }, body, client }),
				'octoja.customChecks.updateCredential',
			)
		},
		/**
		 * Preview the layout rendering of a custom check.
		 */
		async layoutPreview(
			body: PreviewCustomCheckLayoutBody,
		): Promise<OctojaResult<PostCustomChecksLayoutPreviewResponse>> {
			return toResult(
				postCustomChecksLayoutPreview({ body, client }),
				'octoja.customChecks.layoutPreview',
			)
		},
		/**
		 * Preview the result text rendering of a custom check.
		 */
		async textPreview(
			body: PreviewCustomCheckTextBody,
		): Promise<OctojaResult<PostCustomChecksTextPreviewResponse>> {
			return toResult(
				postCustomChecksTextPreview({ body, client }),
				'octoja.customChecks.textPreview',
			)
		},
		/**
		 * Preview the SNMP schema of a custom check.
		 */
		async snmpPreviewSchema(
			body: PreviewSnmpSchemaBody,
		): Promise<OctojaResult<PostCustomChecksSnmpPreviewSchemaResponse>> {
			return toResult(
				postCustomChecksSnmpPreviewSchema({ body, client }),
				'octoja.customChecks.snmpPreviewSchema',
			)
		},
	}
}

export type CustomChecksResource = ReturnType<typeof createCustomChecksResource>
