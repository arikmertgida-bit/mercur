import { DeleteResponse, HttpTypes, PaginatedResponse } from "@medusajs/types"
import { ProductCategoryDTO } from "../product/common"
import { VendorMediaImage } from "./media-image"
import { VendorProduct } from "./product"

// The vendor category routes send Medusa's HTTP category with Mercur's
// `is_restricted` column and select the `media_images` link by default.
export type VendorProductCategory = Omit<
  HttpTypes.AdminProductCategory,
  "parent_category" | "category_children"
> & {
  is_restricted: boolean
  parent_category: VendorProductCategory | null
  category_children: VendorProductCategory[]
  media_images?: VendorMediaImage[] | null
}

// The admin category routes select the category's `media_images` link by default.
export type AdminProductCategory = ProductCategoryDTO & {
  media_images?: VendorMediaImage[] | null
}

export interface AdminProductCategoryResponse {
  product_category: AdminProductCategory
}

export type AdminProductCategoryListResponse = PaginatedResponse<{
  product_categories: AdminProductCategory[]
}>

export type AdminProductCategoryDeleteResponse =
  DeleteResponse<"product_category">

export interface VendorProductCategoryResponse {
  product_category: VendorProductCategory
}

export type VendorProductCategoryListResponse = PaginatedResponse<{
  product_categories: VendorProductCategory[]
}>

export type VendorProductCategoryProductsResponse = PaginatedResponse<{
  products: VendorProduct[]
}>
