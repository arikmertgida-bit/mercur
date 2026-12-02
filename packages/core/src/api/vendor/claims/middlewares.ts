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

import {
  OrderScopedFilterFields,
  validateSellerOrder,
} from "../orders/helpers"
import { vendorClaimQueryConfig } from "./query-config"
import { validateSellerClaim } from "./helpers"
import {
  VendorGetClaimParams,
  VendorGetClaimsParams,
  VendorPostCancelClaimReq,
  VendorPostClaimItemsReq,
  VendorPostClaimsAddItemsActionReq,
  VendorPostClaimsAddItemsReq,
  VendorPostClaimsItemsActionReq,
  VendorPostClaimsRequestItemsReturnActionReq,
  VendorPostClaimsRequestReturnItemsReq,
  VendorPostClaimsShippingActionReq,
  VendorPostClaimsShippingReq,
  VendorPostOrderClaimsReq,
} from "./validators"
import { getSellerId } from "../../utils/seller-context"

const assertSellerOwnsClaimInParam = async (
  req: AuthenticatedMedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const sellerId = getSellerId(req)
  const { id } = req.params
  await validateSellerClaim(req.scope, sellerId, id)
  return next()
}

const applySellerClaimsFilter = async (
  req: AuthenticatedMedusaRequest<never, OrderScopedFilterFields>,
  res: MedusaResponse,
  next: MedusaNextFunction
) => {
  if (req.filterableFields.order_id) {
    await validateSellerOrder(
      req.scope,
      getSellerId(req),
      req.filterableFields.order_id
    )
    return next()
  }

  req.filterableFields.seller_id = getSellerId(req)

  return maybeApplyLinkFilter({
    entryPoint: "order_seller",
    resourceId: "order_id",
    filterableField: "seller_id",
    filterByField: "order_id",
  })(req, res, next)
}

export const vendorClaimsMiddlewares: MiddlewareRoute[] = [
  {
    method: ["GET"],
    matcher: "/vendor/claims",
    middlewares: [
      requirePermission("orders.returns", "view"),
      validateAndTransformQuery(
        VendorGetClaimsParams,
        vendorClaimQueryConfig.list
      ),
      applySellerClaimsFilter,
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/claims",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostOrderClaimsReq),
      requireSellerOwned({
        entity: "order",
        from: "body.order_id",
      }),
      requireSellerOwned({
        entity: "return_reason",
        from: "body.reason_id",
      }),
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/claims/:id",
    middlewares: [
      requirePermission("orders.returns", "view"),
      validateAndTransformQuery(
        VendorGetClaimParams,
        vendorClaimQueryConfig.retrieve
      ),
      assertSellerOwnsClaimInParam,
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/claims/:id/cancel",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostCancelClaimReq),
      assertSellerOwnsClaimInParam,
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/claims/:id/request",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      assertSellerOwnsClaimInParam],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/claims/:id/request",
    middlewares: [
      requirePermission("orders.returns", "manage"),
      assertSellerOwnsClaimInParam],
  },
  {
    method: ["POST"],
    matcher: "/vendor/claims/:id/claim-items",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostClaimItemsReq),
      assertSellerOwnsClaimInParam,
      requireSellerOwned({
        entity: "claim_order_item",
        from: "body.items[].id",
        within: "params.id",
      }),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/claims/:id/claim-items/:action_id",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostClaimsItemsActionReq),
      assertSellerOwnsClaimInParam,
      requireSellerOwned({
        entity: "return_reason",
        from: "body.reason_id",
      }),
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/claims/:id/claim-items/:action_id",
    middlewares: [
      requirePermission("orders.returns", "manage"),
      assertSellerOwnsClaimInParam],
  },
  {
    method: ["POST"],
    matcher: "/vendor/claims/:id/inbound/items",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostClaimsRequestReturnItemsReq),
      assertSellerOwnsClaimInParam,
      requireSellerOwned({
        entity: "claim_order_item",
        from: "body.items[].id",
        within: "params.id",
      }),
      requireSellerOwned({
        entity: "return_reason",
        from: "body.items[].reason_id",
      }),
      requireSellerOwned({
        entity: "stock_location",
        from: "body.location_id",
      }),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/claims/:id/inbound/items/:action_id",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostClaimsRequestItemsReturnActionReq),
      assertSellerOwnsClaimInParam,
      requireSellerOwned({
        entity: "return_reason",
        from: "body.reason_id",
      }),
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/claims/:id/inbound/items/:action_id",
    middlewares: [
      requirePermission("orders.returns", "manage"),
      assertSellerOwnsClaimInParam],
  },
  {
    method: ["POST"],
    matcher: "/vendor/claims/:id/inbound/shipping-method",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostClaimsShippingReq),
      assertSellerOwnsClaimInParam,
      requireSellerOwned({
        entity: "shipping_option",
        from: "body.shipping_option_id",
      }),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/claims/:id/inbound/shipping-method/:action_id",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostClaimsShippingActionReq),
      assertSellerOwnsClaimInParam,
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/claims/:id/inbound/shipping-method/:action_id",
    middlewares: [
      requirePermission("orders.returns", "manage"),
      assertSellerOwnsClaimInParam],
  },
  {
    method: ["POST"],
    matcher: "/vendor/claims/:id/outbound/items",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostClaimsAddItemsReq),
      assertSellerOwnsClaimInParam,
      requireSellerOwned({
        entity: "product_variant",
        from: "body.items[].variant_id",
      }),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/claims/:id/outbound/items/:action_id",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostClaimsAddItemsActionReq),
      assertSellerOwnsClaimInParam,
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/claims/:id/outbound/items/:action_id",
    middlewares: [
      requirePermission("orders.returns", "manage"),
      assertSellerOwnsClaimInParam],
  },
  {
    method: ["POST"],
    matcher: "/vendor/claims/:id/outbound/shipping-method",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostClaimsShippingReq),
      assertSellerOwnsClaimInParam,
      requireSellerOwned({
        entity: "shipping_option",
        from: "body.shipping_option_id",
      }),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/claims/:id/outbound/shipping-method/:action_id",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostClaimsShippingActionReq),
      assertSellerOwnsClaimInParam,
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/claims/:id/outbound/shipping-method/:action_id",
    middlewares: [
      requirePermission("orders.returns", "manage"),
      assertSellerOwnsClaimInParam],
  },
]
