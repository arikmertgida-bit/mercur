import {
  DeleteResponse,
  HttpTypes,
  PaginatedResponse,
  SalesChannelDTO,
  ShippingProfileDTO,
} from "@medusajs/types"
import {
  ProductAttributeDTO,
  ProductAttributeValueDTO,
  ProductChangeDTO,
  ProductDTO,
  ProductVariantDTO,
} from "../product/common"
import { SellerDTO } from "../seller/common"
import { VendorProductCategory } from "./product-category"

/**
 * A product as the admin product detail routes send it: Mercur's product plus
 * the linked sales channels and shipping profile the admin queries can select.
 */
export type AdminProduct = ProductDTO & {
  sales_channels?: SalesChannelDTO[]
  shipping_profile?: ShippingProfileDTO | null
}

export interface AdminProductResponse {
  product: AdminProduct
}

export type AdminProductListResponse = PaginatedResponse<{
  products: ProductDTO[]
}>

export type AdminProductDeleteResponse = DeleteResponse<"product">

export interface AdminProductVariantResponse {
  variant: ProductVariantDTO
}

export type AdminProductVariantListResponse = PaginatedResponse<{
  variants: ProductVariantDTO[]
}>

/**
 * A variant as the vendor product routes send it: Medusa's HTTP variant (string
 * dates, price and inventory links) plus Mercur's attribute values and images.
 */
export type VendorProductVariant = Omit<
  HttpTypes.AdminProductVariant,
  "images"
> & {
  attribute_values?: ProductAttributeValueDTO[]
  images?: HttpTypes.AdminProductImage[]
}

/**
 * A product as the vendor product routes send it: Medusa's HTTP product (string
 * dates, linked sales channels and shipping profile) plus Mercur's relations.
 */
export type VendorProduct = Omit<
  HttpTypes.AdminProduct,
  "variants" | "categories"
> & {
  variants: VendorProductVariant[] | null
  categories?: VendorProductCategory[] | null
  variant_attributes?: ProductAttributeDTO[]
  custom_attributes?: ProductAttributeDTO[]
  attribute_values?: ProductAttributeValueDTO[]
  attributes?: ProductAttributeDTO[]
  sellers?: SellerDTO[]
  changes?: ProductChangeDTO[]
}

export interface VendorProductResponse {
  /**
   * The product's details.
   */
  product: VendorProduct
}

export type VendorProductListResponse = PaginatedResponse<{
  /**
   * The list of products.
   */
  products: VendorProduct[]
}>

export interface VendorProductVariantResponse {
  /**
   * The product variant's details.
   */
  variant: VendorProductVariant
}

export type VendorProductVariantListResponse = PaginatedResponse<{
  /**
   * The list of product variants.
   */
  variants: VendorProductVariant[]
}>

export interface VendorDeleteResponse {
  /**
   * The ID of the deleted resource.
   */
  id: string
  /**
   * The type of the deleted resource.
   */
  object: string
  /**
   * Whether the resource was deleted.
   */
  deleted: boolean
}
