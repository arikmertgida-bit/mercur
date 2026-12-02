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
import { createBatchBody } from "@medusajs/medusa/api/utils/validators"

import {
  vendorShippingOptionQueryConfig,
  vendorShippingOptionRuleQueryConfig,
} from "./query-config"
import {
  VendorCreateShippingOption,
  VendorCreateShippingOptionRule,
  VendorGetShippingOptionParams,
  VendorGetShippingOptionRuleParams,
  VendorGetShippingOptionsParams,
  VendorUpdateShippingOption,
  VendorUpdateShippingOptionRule,
} from "./validators"
import { getSellerId } from "../../utils/seller-context"

const applySellerShippingOptionLinkFilter = (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) => {
  req.filterableFields.seller_id = getSellerId(req)

  return maybeApplyLinkFilter({
    entryPoint: "shipping_option_seller",
    resourceId: "shipping_option_id",
    filterableField: "seller_id",
  })(req, res, next)
}

export const vendorShippingOptionsMiddlewares: MiddlewareRoute[] = [
  {
    method: ["GET"],
    matcher: "/vendor/shipping-options",
    middlewares: [
      requirePermission("shipping_options", "view"),
      validateAndTransformQuery(
        VendorGetShippingOptionsParams,
        vendorShippingOptionQueryConfig.list
      ),
      // Mirrors admin's `/admin/shipping-options` middleware: the raw
      // `stock_location_id` query param doesn't exist on `shipping_option`
      // — it has to be translated into a `service_zone.fulfillment_set_id`
      // filter via the `location_fulfillment_set` link. Without this hop
      // the query graph blows up with a 500 on
      // `?stock_location_id=sloc_…`.
      maybeApplyLinkFilter({
        entryPoint: "location_fulfillment_set",
        resourceId: "fulfillment_set_id",
        filterableField: "stock_location_id",
        filterByField: "service_zone.fulfillment_set_id",
      }),
      applySellerShippingOptionLinkFilter,
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/shipping-options",
    middlewares: [
      requirePermission("shipping_options", "edit"),
      validateAndTransformBody(VendorCreateShippingOption),
      requireSellerOwned({ entity: "service_zone", from: "body.service_zone_id" }),
      requireSellerOwned({
        entity: "shipping_profile",
        from: "body.shipping_profile_id",
      }),
      validateAndTransformQuery(
        VendorGetShippingOptionParams,
        vendorShippingOptionQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/shipping-options/:id",
    middlewares: [
      requirePermission("shipping_options", "view"),
      validateAndTransformQuery(
        VendorGetShippingOptionParams,
        vendorShippingOptionQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/shipping-options/:id",
    middlewares: [
      requirePermission("shipping_options", "edit"),
      validateAndTransformBody(VendorUpdateShippingOption),
      requireSellerOwned({ entity: "shipping_option", from: "params.id" }),
      requireSellerOwned({
        entity: "shipping_profile",
        from: "body.shipping_profile_id",
      }),
      requireSellerOwned({
        entity: "shipping_option_price",
        from: "body.prices[].id",
        within: "params.id",
      }),
      requireSellerOwned({
        entity: "shipping_option_rule",
        from: "body.rules[].id",
        within: "params.id",
      }),
      validateAndTransformQuery(
        VendorGetShippingOptionParams,
        vendorShippingOptionQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/shipping-options/:id",
    middlewares: [
      requirePermission("shipping_options", "manage"),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/shipping-options/:id/rules/batch",
    middlewares: [
      requirePermission("shipping_options", "edit"),
      validateAndTransformBody(
        createBatchBody(
          VendorCreateShippingOptionRule,
          VendorUpdateShippingOptionRule
        )
      ),
      requireSellerOwned({ entity: "shipping_option", from: "params.id" }),
      requireSellerOwned({
        entity: "shipping_option_rule",
        from: ["body.update[].id", "body.delete[]"],
        within: "params.id",
      }),
      validateAndTransformQuery(
        VendorGetShippingOptionRuleParams,
        vendorShippingOptionRuleQueryConfig.retrieve
      ),
    ],
  },
]
