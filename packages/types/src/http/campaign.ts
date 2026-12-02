import { DeleteResponse, HttpTypes, PaginatedResponse } from "@medusajs/types"

// The vendor routes serialize the same `campaign` graph the admin routes do, so
// the wire shape (string dates) is Medusa's HTTP campaign — not the module DTO.
// The promotions are included when the request's fields select them.
export type VendorCampaign = HttpTypes.AdminCampaign & {
  promotions?: HttpTypes.AdminPromotion[]
}

export type VendorCampaignResponse = {
  campaign: VendorCampaign
}

export type VendorCampaignListResponse = PaginatedResponse<{
  campaigns: VendorCampaign[]
}>

export type VendorCampaignDeleteResponse = DeleteResponse<"campaign">
