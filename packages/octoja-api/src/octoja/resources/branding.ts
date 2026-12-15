import type { Client } from '../../generated/client/types.gen'
import {
	getBranding,
	getBrandingCss,
	getBrandingCustomersById,
	getBrandingCustomersByIdIcon,
	getBrandingCustomersByIdLogo,
	getBrandingIcon,
	getBrandingLogo,
	getBrandingMascot,
	getBrandingQuickSupportLogo,
	postBrandingCustomersById,
} from '../../generated/sdk.gen'
import type {
	GetBrandingCssResponse,
	GetBrandingCustomersByIdIconResponse,
	GetBrandingCustomersByIdLogoResponse,
	GetBrandingCustomersByIdResponse,
	GetBrandingIconData,
	GetBrandingIconResponse,
	GetBrandingLogoData,
	GetBrandingLogoResponse,
	GetBrandingMascotResponse,
	GetBrandingQuickSupportLogoResponse,
	GetBrandingResponse,
	PostBrandingCustomersByIdData,
	PostBrandingCustomersByIdResponse,
} from '../../generated/types.gen'
import { type OctojaResult, toResult } from '../../shared/result'

export type BrandingIconQuery = GetBrandingIconData['query']
export type BrandingLogoQuery = GetBrandingLogoData['query']
export type UpdateCustomerBrandingBody = PostBrandingCustomersByIdData['body']

/**
 * Instance branding: CSS, logo/icon/mascot assets, quick-support logo and
 * per-customer branding overrides.
 */
export function createBrandingResource(client: Client) {
	return {
		/**
		 * Read the generated branding CSS.
		 */
		async css(): Promise<OctojaResult<GetBrandingCssResponse>> {
			return toResult(getBrandingCss({ client }), 'octoja.branding.css')
		},
		/**
		 * Read the instance branding metadata.
		 */
		async get(): Promise<OctojaResult<GetBrandingResponse>> {
			return toResult(getBranding({ client }), 'octoja.branding.get')
		},
		/**
		 * Read the branding icon, optionally for a specific `theme`.
		 */
		async icon(query?: BrandingIconQuery): Promise<OctojaResult<GetBrandingIconResponse>> {
			return toResult(getBrandingIcon({ query, client }), 'octoja.branding.icon')
		},
		/**
		 * Read the branding logo, optionally for a specific `theme`.
		 */
		async logo(query?: BrandingLogoQuery): Promise<OctojaResult<GetBrandingLogoResponse>> {
			return toResult(getBrandingLogo({ query, client }), 'octoja.branding.logo')
		},
		/**
		 * Read the branding mascot image.
		 */
		async mascot(): Promise<OctojaResult<GetBrandingMascotResponse>> {
			return toResult(getBrandingMascot({ client }), 'octoja.branding.mascot')
		},
		/**
		 * Read the quick-support logo.
		 */
		async quickSupportLogo(): Promise<OctojaResult<GetBrandingQuickSupportLogoResponse>> {
			return toResult(
				getBrandingQuickSupportLogo({ client }),
				'octoja.branding.quickSupportLogo',
			)
		},
		customers: {
			/**
			 * Read the branding overrides of the customer identified by `id`.
			 */
			async get(id: string): Promise<OctojaResult<GetBrandingCustomersByIdResponse>> {
				return toResult(
					getBrandingCustomersById({ path: { id }, client }),
					'octoja.branding.customers.get',
				)
			},
			/**
			 * Update the branding overrides of the customer identified by `id`.
			 */
			async update(
				id: string,
				body: UpdateCustomerBrandingBody,
			): Promise<OctojaResult<PostBrandingCustomersByIdResponse>> {
				return toResult(
					postBrandingCustomersById({ path: { id }, body, client }),
					'octoja.branding.customers.update',
				)
			},
			/**
			 * Read the icon of the customer identified by `id`.
			 */
			async icon(id: string): Promise<OctojaResult<GetBrandingCustomersByIdIconResponse>> {
				return toResult(
					getBrandingCustomersByIdIcon({ path: { id }, client }),
					'octoja.branding.customers.icon',
				)
			},
			/**
			 * Read the logo of the customer identified by `id`.
			 */
			async logo(id: string): Promise<OctojaResult<GetBrandingCustomersByIdLogoResponse>> {
				return toResult(
					getBrandingCustomersByIdLogo({ path: { id }, client }),
					'octoja.branding.customers.logo',
				)
			},
		},
	}
}

export type BrandingResource = ReturnType<typeof createBrandingResource>
