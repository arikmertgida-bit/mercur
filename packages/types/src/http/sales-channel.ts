import { HttpTypes, PaginatedResponse } from "@medusajs/types"

export interface VendorSalesChannelResponse {
  /**
   * The sales channel's details.
   */
  sales_channel: HttpTypes.AdminSalesChannel
}

export type VendorSalesChannelListResponse = PaginatedResponse<{
  /**
   * The list of sales channels.
   */
  sales_channels: HttpTypes.AdminSalesChannel[]
}>
