import type { Client } from '../../generated/client/types.gen'
import {
	deleteApiV1OffersErpSelectionsErpSelectionId,
	getApiV1OffersErpSelectionsErpSelectionId,
	getApiV1OffersErpSelectionsMatPicker,
	getApiV1OffersErpSelectionsMatPickerErpSelectionId,
	postApiV1OffersErpSelections,
	putApiV1OffersErpSelectionsErpSelectionId,
} from '../../generated/sdk.gen'
import type {
	DeleteApiV1OffersErpSelectionsErpSelectionIdResponse,
	GetApiV1OffersErpSelectionsErpSelectionIdResponse,
	GetApiV1OffersErpSelectionsMatPickerData,
	GetApiV1OffersErpSelectionsMatPickerErpSelectionIdResponse,
	GetApiV1OffersErpSelectionsMatPickerResponse,
	PostApiV1OffersErpSelectionsData,
	PostApiV1OffersErpSelectionsResponse,
	PutApiV1OffersErpSelectionsErpSelectionIdData,
	PutApiV1OffersErpSelectionsErpSelectionIdResponse,
} from '../../generated/types.gen'
import { type TanssResult, toResult } from '../../shared/result'

export type CreateErpSelectionBody = PostApiV1OffersErpSelectionsData['body']
export type UpdateErpSelectionBody = PutApiV1OffersErpSelectionsErpSelectionIdData['body']
export type MatPickerQuery = GetApiV1OffersErpSelectionsMatPickerData['query']

/**
 * Offer ERP selections (`/api/v1/offers/erpSelections*`): material
 * selections used in offer templates.
 */
export function createOffersResource(client: Client) {
	return {
		/**
		 * Create a new ERP selection including its materials.
		 */
		async create(
			body: CreateErpSelectionBody,
		): Promise<TanssResult<PostApiV1OffersErpSelectionsResponse>> {
			return toResult(postApiV1OffersErpSelections({ body, client }), 'tanss.offers.create')
		},
		/**
		 * Fetch an ERP selection (including material) by id.
		 */
		async get(
			erpSelectionId: number,
		): Promise<TanssResult<GetApiV1OffersErpSelectionsErpSelectionIdResponse>> {
			return toResult(
				getApiV1OffersErpSelectionsErpSelectionId({
					path: { erpSelectionId },
					client,
				}),
				'tanss.offers.get',
			)
		},
		/**
		 * Update an ERP selection and save all attached materials.
		 */
		async update(
			erpSelectionId: number,
			body: UpdateErpSelectionBody,
		): Promise<TanssResult<PutApiV1OffersErpSelectionsErpSelectionIdResponse>> {
			return toResult(
				putApiV1OffersErpSelectionsErpSelectionId({
					path: { erpSelectionId },
					body,
					client,
				}),
				'tanss.offers.update',
			)
		},
		/**
		 * Delete an ERP selection.
		 */
		async remove(
			erpSelectionId: number,
		): Promise<TanssResult<DeleteApiV1OffersErpSelectionsErpSelectionIdResponse>> {
			// The endpoint answers 204 with an empty JSON object at runtime.
			return toResult(
				deleteApiV1OffersErpSelectionsErpSelectionId({
					path: { erpSelectionId },
					client,
				}),
				'tanss.offers.remove',
			)
		},
		/**
		 * List materials for the "material picker".
		 */
		async matPicker(
			query: MatPickerQuery,
		): Promise<TanssResult<GetApiV1OffersErpSelectionsMatPickerResponse>> {
			return toResult(
				getApiV1OffersErpSelectionsMatPicker({ query, client }),
				'tanss.offers.matPicker',
			)
		},
		/**
		 * List materials of the picker scoped to a given ERP selection.
		 */
		async matPickerBySelection(
			erpSelectionId: number,
		): Promise<TanssResult<GetApiV1OffersErpSelectionsMatPickerErpSelectionIdResponse>> {
			return toResult(
				getApiV1OffersErpSelectionsMatPickerErpSelectionId({
					path: { erpSelectionId },
					client,
				}),
				'tanss.offers.matPickerBySelection',
			)
		},
	}
}

export type OffersResource = ReturnType<typeof createOffersResource>
