import type { Client } from '../../generated/client/types.gen'
import {
	deleteApiErpV1CompanyCategoriesCategoryId,
	deleteApiErpV1TypesTypeId,
	getApiErpV1CompanyCategories,
	getApiErpV1CompanyCategoriesCategoryId,
	getApiErpV1Types,
	getApiErpV1TypesTypeId,
	postApiErpV1CompanyCategoriesCategoryId,
	postApiErpV1Types,
	putApiErpV1CompanyCategoriesCategoryId,
	putApiErpV1TypesTypeId,
} from '../../generated/sdk.gen'
import type {
	GetApiErpV1CompanyCategoriesCategoryIdResponse,
	GetApiErpV1CompanyCategoriesResponse,
	GetApiErpV1TypesResponse,
	GetApiErpV1TypesTypeIdResponse,
	PostApiErpV1CompanyCategoriesCategoryIdData,
	PostApiErpV1CompanyCategoriesCategoryIdResponse,
	PostApiErpV1TypesData,
	PostApiErpV1TypesResponse,
	PutApiErpV1CompanyCategoriesCategoryIdData,
	PutApiErpV1CompanyCategoriesCategoryIdResponse,
	PutApiErpV1TypesTypeIdData,
	PutApiErpV1TypesTypeIdResponse,
} from '../../generated/types.gen'
import { type TanssResult, toResult, toVoidResult } from '../../shared/result'

export type CreateCompanyCategoryBody = PostApiErpV1CompanyCategoriesCategoryIdData['body']
export type UpdateCompanyCategoryBody = PutApiErpV1CompanyCategoriesCategoryIdData['body']
export type CreateCompanyTypeBody = PostApiErpV1TypesData['body']
export type UpdateCompanyTypeBody = PutApiErpV1TypesTypeIdData['body']

/**
 * Company classifications: categories (Firmen-Kategorien) each grouping
 * company types (Firmen-Typen).
 */
export function createCategoriesResource(client: Client) {
	return {
		/**
		 * List all company categories with their associated company types.
		 */
		async list(): Promise<TanssResult<GetApiErpV1CompanyCategoriesResponse>> {
			return toResult(getApiErpV1CompanyCategories({ client }), 'erp.categories.list')
		},
		/**
		 * Read the single company category identified by `categoryId`.
		 */
		async get(
			categoryId: number,
		): Promise<TanssResult<GetApiErpV1CompanyCategoriesCategoryIdResponse>> {
			return toResult(
				getApiErpV1CompanyCategoriesCategoryId({ path: { categoryId }, client }),
				'erp.categories.get',
			)
		},
		/**
		 * Create a new company category.
		 */
		async create(
			categoryId: string,
			body: CreateCompanyCategoryBody,
		): Promise<TanssResult<PostApiErpV1CompanyCategoriesCategoryIdResponse>> {
			return toResult(
				postApiErpV1CompanyCategoriesCategoryId({
					path: { categoryId },
					body,
					client,
				}),
				'erp.categories.create',
			)
		},
		/**
		 * Update the company category identified by `categoryId`.
		 */
		async update(
			categoryId: number,
			body: UpdateCompanyCategoryBody,
		): Promise<TanssResult<PutApiErpV1CompanyCategoriesCategoryIdResponse>> {
			return toResult(
				putApiErpV1CompanyCategoriesCategoryId({
					path: { categoryId },
					body,
					client,
				}),
				'erp.categories.update',
			)
		},
		/**
		 * Delete the company category identified by `categoryId`.
		 */
		async remove(categoryId: number): Promise<TanssResult<void>> {
			return toVoidResult(
				deleteApiErpV1CompanyCategoriesCategoryId({ path: { categoryId }, client }),
				'erp.categories.remove',
			)
		},
	}
}

export type CategoriesResource = ReturnType<typeof createCategoriesResource>

/**
 * Company types (Firmen-Typen) belonging to a category.
 */
export function createCompanyTypesResource(client: Client) {
	return {
		/**
		 * List all company types configured in TANSS.
		 */
		async list(): Promise<TanssResult<GetApiErpV1TypesResponse>> {
			return toResult(getApiErpV1Types({ client }), 'erp.types.list')
		},
		/**
		 * Read the single company type identified by `typeId`.
		 */
		async get(typeId: number): Promise<TanssResult<GetApiErpV1TypesTypeIdResponse>> {
			return toResult(getApiErpV1TypesTypeId({ path: { typeId }, client }), 'erp.types.get')
		},
		/**
		 * Create a new company type and assign it to a category.
		 */
		async create(body: CreateCompanyTypeBody): Promise<TanssResult<PostApiErpV1TypesResponse>> {
			return toResult(postApiErpV1Types({ body, client }), 'erp.types.create')
		},
		/**
		 * Update the company type identified by `typeId`.
		 */
		async update(
			typeId: number,
			body: UpdateCompanyTypeBody,
		): Promise<TanssResult<PutApiErpV1TypesTypeIdResponse>> {
			return toResult(
				putApiErpV1TypesTypeId({ path: { typeId }, body, client }),
				'erp.types.update',
			)
		},
		/**
		 * Delete the company type identified by `typeId`.
		 */
		async remove(typeId: number): Promise<TanssResult<void>> {
			return toVoidResult(
				deleteApiErpV1TypesTypeId({ path: { typeId }, client }),
				'erp.types.remove',
			)
		},
	}
}

export type CompanyTypesResource = ReturnType<typeof createCompanyTypesResource>
