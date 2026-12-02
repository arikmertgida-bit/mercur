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
import { vendorReturnQueryConfig } from "./query-config"
import {
  VendorGetReturnParams,
  VendorGetReturnsOrderParams,
  VendorGetReturnsParams,
  VendorPostCancelReturnReq,
  VendorPostReceiveReturnsReq,
  VendorPostReturnsConfirmRequestReq,
  VendorPostReturnsReceiveItemsReq,
  VendorPostReturnsReq,
  VendorPostReturnsRequestItemsActionReq,
  VendorPostReturnsRequestItemsReq,
  VendorPostReturnsReturnReq,
  VendorPostReturnsShippingActionReq,
  VendorPostReturnsShippingReq,
} from "./validators"
import { getSellerId } from "../../utils/seller-context"

const applySellerOrderLinkFilter = async (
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

export const vendorReturnsMiddlewares: MiddlewareRoute[] = [
  {
    method: ["GET"],
    matcher: "/vendor/returns",
    middlewares: [
      requirePermission("orders.returns", "view"),
      validateAndTransformQuery(
        VendorGetReturnsParams,
        vendorReturnQueryConfig.list
      ),
      applySellerOrderLinkFilter,
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/returns/:id",
    middlewares: [
      requirePermission("orders.returns", "view"),
      validateAndTransformQuery(
        VendorGetReturnParams,
        vendorReturnQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/returns/:id",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostReturnsReturnReq),
      requireSellerOwned({
        entity: "stock_location",
        from: "body.location_id",
      }),
      validateAndTransformQuery(
        VendorGetReturnsOrderParams,
        vendorReturnQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/returns",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostReturnsReq),
      requireSellerOwned({
        entity: "order",
        from: "body.order_id",
      }),
      requireSellerOwned({
        entity: "stock_location",
        from: "body.location_id",
      }),
      validateAndTransformQuery(
        VendorGetReturnsOrderParams,
        vendorReturnQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/returns/:id/request-items",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostReturnsRequestItemsReq),
      requireSellerOwned({
        entity: "return_order_item",
        from: "body.items[].id",
        within: "params.id",
      }),
      requireSellerOwned({
        entity: "return_reason",
        from: "body.items[].reason_id",
      }),
      validateAndTransformQuery(
        VendorGetReturnsOrderParams,
        vendorReturnQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/returns/:id/request-items/:action_id",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostReturnsRequestItemsActionReq),
      requireSellerOwned({
        entity: "return_reason",
        from: "body.reason_id",
      }),
      validateAndTransformQuery(
        VendorGetReturnsOrderParams,
        vendorReturnQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/returns/:id/request-items/:action_id",
    middlewares: [
      requirePermission("orders.returns", "manage"),
      validateAndTransformQuery(
        VendorGetReturnsOrderParams,
        vendorReturnQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/returns/:id/shipping-method",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostReturnsShippingReq),
      requireSellerOwned({
        entity: "shipping_option",
        from: "body.shipping_option_id",
      }),
      validateAndTransformQuery(
        VendorGetReturnsOrderParams,
        vendorReturnQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/returns/:id/shipping-method/:action_id",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostReturnsShippingActionReq),
      validateAndTransformQuery(
        VendorGetReturnsOrderParams,
        vendorReturnQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/returns/:id/shipping-method/:action_id",
    middlewares: [
      requirePermission("orders.returns", "manage"),
      validateAndTransformQuery(
        VendorGetReturnsOrderParams,
        vendorReturnQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/returns/:id/request",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostReturnsConfirmRequestReq),
      validateAndTransformQuery(
        VendorGetReturnsOrderParams,
        vendorReturnQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/returns/:id/cancel",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostCancelReturnReq),
      validateAndTransformQuery(
        VendorGetReturnsOrderParams,
        vendorReturnQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/returns/:id/request",
    middlewares: [
      requirePermission("orders.returns", "manage"),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/returns/:id/receive",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostReceiveReturnsReq),
      validateAndTransformQuery(
        VendorGetReturnsOrderParams,
        vendorReturnQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/returns/:id/receive",
    middlewares: [
      requirePermission("orders.returns", "manage"),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/returns/:id/receive/confirm",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostReturnsConfirmRequestReq),
      validateAndTransformQuery(
        VendorGetReturnsOrderParams,
        vendorReturnQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/returns/:id/receive-items",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostReturnsReceiveItemsReq),
      requireSellerOwned({
        entity: "return_order_item",
        from: "body.items[].id",
        within: "params.id",
      }),
      validateAndTransformQuery(
        VendorGetReturnsOrderParams,
        vendorReturnQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/returns/:id/receive-items/:action_id",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostReturnsRequestItemsActionReq),
      requireSellerOwned({
        entity: "return_reason",
        from: "body.reason_id",
      }),
      validateAndTransformQuery(
        VendorGetReturnsOrderParams,
        vendorReturnQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/returns/:id/receive-items/:action_id",
    middlewares: [
      requirePermission("orders.returns", "manage"),
      validateAndTransformQuery(
        VendorGetReturnsOrderParams,
        vendorReturnQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/returns/:id/dismiss-items",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostReturnsReceiveItemsReq),
      requireSellerOwned({
        entity: "return_order_item",
        from: "body.items[].id",
        within: "params.id",
      }),
      validateAndTransformQuery(
        VendorGetReturnsOrderParams,
        vendorReturnQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/returns/:id/dismiss-items/:action_id",
    middlewares: [
      requirePermission("orders.returns", "edit"),
      validateAndTransformBody(VendorPostReturnsRequestItemsActionReq),
      requireSellerOwned({
        entity: "return_reason",
        from: "body.reason_id",
      }),
      validateAndTransformQuery(
        VendorGetReturnsOrderParams,
        vendorReturnQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/returns/:id/dismiss-items/:action_id",
    middlewares: [
      requirePermission("orders.returns", "manage"),
      validateAndTransformQuery(
        VendorGetReturnsOrderParams,
        vendorReturnQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/returns/:id/mark-seen",
    middlewares: [requirePermission("orders.returns", "view")],
  },
]
