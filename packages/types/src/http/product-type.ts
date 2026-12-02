import { HttpTypes, PaginatedResponse } from "@medusajs/types"

export interface VendorProductTypeResponse {
  /**
   * The product type's details.
   */
  product_type: HttpTypes.AdminProductType
}

export type VendorProductTypeListResponse = PaginatedResponse<{
  /**
   * The list of product types.
   */
  product_types: HttpTypes.AdminProductType[]
}>
