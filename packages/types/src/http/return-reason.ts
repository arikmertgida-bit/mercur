import { HttpTypes, PaginatedResponse } from "@medusajs/types"

export interface VendorReturnReasonResponse {
  /**
   * The return reason's details.
   */
  return_reason: HttpTypes.AdminReturnReason
}

export type VendorReturnReasonListResponse = PaginatedResponse<{
  /**
   * The list of return reasons.
   */
  return_reasons: HttpTypes.AdminReturnReason[]
}>
