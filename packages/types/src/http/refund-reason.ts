import { HttpTypes, PaginatedResponse } from "@medusajs/types"

export interface VendorRefundReasonResponse {
  /**
   * The refund reason's details.
   */
  refund_reason: HttpTypes.AdminRefundReason
}

export type VendorRefundReasonListResponse = PaginatedResponse<{
  /**
   * The list of refund reasons.
   */
  refund_reasons: HttpTypes.AdminRefundReason[]
}>
