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

import { vendorPromotionQueryConfig, vendorPromotionRuleQueryConfig, vendorRuleValueQueryConfig } from "./query-config"
import {
  VendorCreatePromotion,
  VendorCreatePromotionRule,
  VendorGetPromotionParams,
  VendorGetPromotionRuleParams,
  VendorGetPromotionRuleTypeParams,
  VendorGetPromotionsParams,
  VendorGetPromotionsRuleValueParams,
  VendorUpdatePromotion,
  VendorUpdatePromotionRule,
} from "./validators"
import { createBatchBody } from "@medusajs/medusa/api/utils/validators"
import { getSellerId } from "../../utils/seller-context"

const applySellerPromotionLinkFilter = (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) => {
  req.filterableFields.seller_id = getSellerId(req)

  return maybeApplyLinkFilter({
    entryPoint: "promotion_seller",
    resourceId: "promotion_id",
    filterableField: "seller_id",
  })(req, res, next)
}

export const vendorPromotionsMiddlewares: MiddlewareRoute[] = [
  {
    method: ["GET"],
    matcher: "/vendor/promotions",
    middlewares: [
      requirePermission("promotions", "view"),
      validateAndTransformQuery(
        VendorGetPromotionsParams,
        vendorPromotionQueryConfig.list
      ),
      applySellerPromotionLinkFilter,
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/promotions",
    middlewares: [
      requirePermission("promotions", "edit"),
      validateAndTransformBody(VendorCreatePromotion),
      requireSellerOwned({ entity: "campaign", from: "body.campaign_id" }),
      validateAndTransformQuery(
        VendorGetPromotionParams,
        vendorPromotionQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/promotions/generate-code",
    // The preview only exists to feed the create call, so it is gated the
    // same way POST /vendor/promotions is.
    middlewares: [requirePermission("promotions", "edit")],
  },
  {
    method: ["GET"],
    matcher: "/vendor/promotions/rule-attribute-options/:rule_type",
    middlewares: [
      requirePermission("promotions", "view"),
      validateAndTransformQuery(
        VendorGetPromotionRuleParams,
        vendorPromotionRuleQueryConfig.list
      ),
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/promotions/rule-value-options/:rule_type/:rule_attribute_id",
    middlewares: [
      requirePermission("promotions", "view"),
      validateAndTransformQuery(
        VendorGetPromotionsRuleValueParams,
        vendorRuleValueQueryConfig.list
      ),
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/promotions/:id",
    middlewares: [
      requirePermission("promotions", "view"),
      validateAndTransformQuery(
        VendorGetPromotionParams,
        vendorPromotionQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/promotions/:id",
    middlewares: [
      requirePermission("promotions", "edit"),
      validateAndTransformBody(VendorUpdatePromotion),
      requireSellerOwned({ entity: "campaign", from: "body.campaign_id" }),
      validateAndTransformQuery(
        VendorGetPromotionParams,
        vendorPromotionQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/promotions/:id",
    middlewares: [
      requirePermission("promotions", "manage"),
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/promotions/:id/:rule_type",
    middlewares: [
      requirePermission("promotions", "view"),
      validateAndTransformQuery(
        VendorGetPromotionRuleTypeParams,
        vendorPromotionQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/promotions/:id/rules/batch",
    middlewares: [
      requirePermission("promotions", "edit"),
      validateAndTransformBody(
        createBatchBody(VendorCreatePromotionRule, VendorUpdatePromotionRule)
      ),
      requireSellerOwned({ entity: "promotion", from: "params.id" }),
      requireSellerOwned({
        entity: "promotion_rule",
        from: ["body.update[].id", "body.delete[]"],
        within: "params.id",
      }),
      validateAndTransformQuery(
        VendorGetPromotionRuleParams,
        vendorPromotionRuleQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/promotions/:id/target-rules/batch",
    middlewares: [
      requirePermission("promotions", "edit"),
      validateAndTransformBody(
        createBatchBody(VendorCreatePromotionRule, VendorUpdatePromotionRule)
      ),
      requireSellerOwned({ entity: "promotion", from: "params.id" }),
      requireSellerOwned({
        entity: "promotion_target_rule",
        from: ["body.update[].id", "body.delete[]"],
        within: "params.id",
      }),
      validateAndTransformQuery(
        VendorGetPromotionRuleParams,
        vendorPromotionRuleQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/promotions/:id/buy-rules/batch",
    middlewares: [
      requirePermission("promotions", "edit"),
      validateAndTransformBody(
        createBatchBody(VendorCreatePromotionRule, VendorUpdatePromotionRule)
      ),
      requireSellerOwned({ entity: "promotion", from: "params.id" }),
      requireSellerOwned({
        entity: "promotion_buy_rule",
        from: ["body.update[].id", "body.delete[]"],
        within: "params.id",
      }),
      validateAndTransformQuery(
        VendorGetPromotionRuleParams,
        vendorPromotionRuleQueryConfig.retrieve
      ),
    ],
  },
]
