import { HttpTypes, PaginatedResponse } from "@medusajs/types"

export interface VendorProductTagResponse {
  /**
   * The product tag's details.
   */
  product_tag: HttpTypes.AdminProductTag
}

export type VendorProductTagListResponse = PaginatedResponse<{
  /**
   * The list of product tags.
   */
  product_tags: HttpTypes.AdminProductTag[]
}>
