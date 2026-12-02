import { requirePermission } from "../../utils"
import { requireSellerOwned } from "../../utils/require-seller-owned"
import {
  AuthenticatedMedusaRequest,
  maybeApplyLinkFilter,
  MedusaNextFunction,
  MedusaResponse,
  MiddlewareRoute,
} from "@medusajs/framework/http"
import {
  validateAndTransformBody,
  validateAndTransformQuery,
} from "@medusajs/framework"
import { createLinkBody } from "@medusajs/medusa/api/utils/validators"

import { applyCampaignFilters } from "./helpers"
import { vendorCampaignQueryConfig } from "./query-config"
import {
  VendorCreateCampaign,
  VendorGetCampaignParams,
  VendorGetCampaignsParams,
  VendorUpdateCampaign,
} from "./validators"
import { getSellerId } from "../../utils/seller-context"

const applySellerCampaignLinkFilter = (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) => {
  req.filterableFields.seller_id = getSellerId(req)

  return maybeApplyLinkFilter({
    entryPoint: "campaign_seller",
    resourceId: "campaign_id",
    filterableField: "seller_id",
  })(req, res, next)
}

export const vendorCampaignsMiddlewares: MiddlewareRoute[] = [
  {
    method: ["GET"],
    matcher: "/vendor/campaigns",
    middlewares: [
      requirePermission("campaigns", "view"),
      validateAndTransformQuery(
        VendorGetCampaignsParams,
        vendorCampaignQueryConfig.list
      ),
      applySellerCampaignLinkFilter,
      applyCampaignFilters,
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/campaigns",
    middlewares: [
      requirePermission("campaigns", "edit"),
      validateAndTransformBody(VendorCreateCampaign),
      validateAndTransformQuery(
        VendorGetCampaignParams,
        vendorCampaignQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/campaigns/:id",
    middlewares: [
      requirePermission("campaigns", "view"),
      validateAndTransformQuery(
        VendorGetCampaignParams,
        vendorCampaignQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/campaigns/:id",
    middlewares: [
      requirePermission("campaigns", "edit"),
      validateAndTransformBody(VendorUpdateCampaign),
      validateAndTransformQuery(
        VendorGetCampaignParams,
        vendorCampaignQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/campaigns/:id",
    middlewares: [
      requirePermission("campaigns", "manage"),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/campaigns/:id/promotions",
    middlewares: [
      requirePermission("campaigns", "edit"),
      validateAndTransformBody(createLinkBody()),
      requireSellerOwned({ entity: "campaign", from: "params.id" }),
      requireSellerOwned({
        entity: "promotion",
        from: ["body.add[]", "body.remove[]"],
      }),
      validateAndTransformQuery(
        VendorGetCampaignParams,
        vendorCampaignQueryConfig.retrieve
      ),
    ],
  },
]
