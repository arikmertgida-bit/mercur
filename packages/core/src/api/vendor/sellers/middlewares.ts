import {
  requirePermission,
  restrictVendorFields,
  VENDOR_CROSS_SELLER_FIELD_SEGMENTS,
} from "../../utils"
import {
  ensureSellerIdParamMiddleware,
  ensureSellerMemberParamMiddleware,
} from "../../utils/ensure-seller-scope-middleware"
import { requireSellerOwned } from "../../utils/require-seller-owned"
import {
  validateAndTransformBody,
  validateAndTransformQuery,
} from "@medusajs/framework"
import { MiddlewareRoute } from "@medusajs/medusa"
import {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaResponse,
} from "@medusajs/framework/http"

import { assertSellerImageUrls } from "../../utils/seller-upload"
import { getSellerId } from "../../utils/seller-context"

import * as QueryConfig from "./query-config"
import {
  VendorCreateSellerAccount,
  VendorGetSellerMembersParams,
  VendorGetSellerParams,
  VendorGetSellersParams,
  VendorInviteMember,
  VendorSelectSeller,
  VendorUpdateMemberRole,
  VendorUpdateSeller,
  VendorUpsertSellerAddress,
  VendorUpsertSellerPaymentDetails,
  VendorUpsertSellerProfessionalDetails,
} from "./validators"

const ensureOwnStoreImages = async (
  req: AuthenticatedMedusaRequest<{
    logo?: string | null
    banner?: string | null
  }>,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  try {
    await assertSellerImageUrls(req.scope, getSellerId(req), [
      req.validatedBody.logo,
      req.validatedBody.banner,
    ])
  } catch (error) {
    return next(error)
  }

  return next()
}

export const vendorSellersMiddlewares: MiddlewareRoute[] = [
  {
    method: ["POST"],
    matcher: "/vendor/sellers/select",
    middlewares: [
      validateAndTransformBody(VendorSelectSeller),
      requireSellerOwned({
        entity: "seller_membership",
        from: "body.seller_id",
      }),
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/sellers/me",
    middlewares: [
      restrictVendorFields(VENDOR_CROSS_SELLER_FIELD_SEGMENTS),
      validateAndTransformQuery(
        VendorGetSellerParams,
        QueryConfig.retrieveVendorSellerQueryConfig
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/sellers/me",
    middlewares: [
      requirePermission("store", "edit"),
      validateAndTransformBody(VendorUpdateSeller),
      ensureOwnStoreImages,
      restrictVendorFields(VENDOR_CROSS_SELLER_FIELD_SEGMENTS),
      validateAndTransformQuery(
        VendorGetSellerParams,
        QueryConfig.retrieveVendorSellerQueryConfig
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/sellers",
    middlewares: [
      validateAndTransformBody(VendorCreateSellerAccount),
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/sellers",
    middlewares: [
      restrictVendorFields(VENDOR_CROSS_SELLER_FIELD_SEGMENTS),
      validateAndTransformQuery(
        VendorGetSellersParams,
        QueryConfig.listVendorSellersQueryConfig
      ),
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/sellers/:id",
    middlewares: [
      requirePermission("store", "view"),
      ensureSellerIdParamMiddleware,
      restrictVendorFields(VENDOR_CROSS_SELLER_FIELD_SEGMENTS),
      validateAndTransformQuery(
        VendorGetSellerParams,
        QueryConfig.retrieveVendorSellerQueryConfig
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/sellers/:id",
    middlewares: [
      requirePermission("store", "edit"),
      ensureSellerIdParamMiddleware,
      validateAndTransformBody(VendorUpdateSeller),
      ensureOwnStoreImages,
      restrictVendorFields(VENDOR_CROSS_SELLER_FIELD_SEGMENTS),
      validateAndTransformQuery(
        VendorGetSellerParams,
        QueryConfig.retrieveVendorSellerQueryConfig
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/sellers/:id/address",
    middlewares: [
      requirePermission("store", "edit"),
      ensureSellerIdParamMiddleware,
      validateAndTransformBody(VendorUpsertSellerAddress),
      restrictVendorFields(VENDOR_CROSS_SELLER_FIELD_SEGMENTS),
      validateAndTransformQuery(
        VendorGetSellerParams,
        QueryConfig.retrieveVendorSellerQueryConfig
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/sellers/:id/payment-details",
    middlewares: [
      requirePermission("store", "edit"),
      ensureSellerIdParamMiddleware,
      validateAndTransformBody(VendorUpsertSellerPaymentDetails),
      restrictVendorFields(VENDOR_CROSS_SELLER_FIELD_SEGMENTS),
      validateAndTransformQuery(
        VendorGetSellerParams,
        QueryConfig.retrieveVendorSellerQueryConfig
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/sellers/:id/professional-details",
    middlewares: [
      requirePermission("store", "edit"),
      ensureSellerIdParamMiddleware,
      validateAndTransformBody(VendorUpsertSellerProfessionalDetails),
      restrictVendorFields(VENDOR_CROSS_SELLER_FIELD_SEGMENTS),
      validateAndTransformQuery(
        VendorGetSellerParams,
        QueryConfig.retrieveVendorSellerQueryConfig
      ),
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/sellers/:id/professional-details",
    middlewares: [
      requirePermission("store", "edit"),
      ensureSellerIdParamMiddleware,
      restrictVendorFields(VENDOR_CROSS_SELLER_FIELD_SEGMENTS),
      validateAndTransformQuery(
        VendorGetSellerParams,
        QueryConfig.retrieveVendorSellerQueryConfig
      ),
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/sellers/:id/members/me",
    middlewares: [
      requirePermission("store", "view"),
      ensureSellerIdParamMiddleware,
      restrictVendorFields(VENDOR_CROSS_SELLER_FIELD_SEGMENTS),
      validateAndTransformQuery(
        VendorGetSellerParams,
        QueryConfig.retrieveVendorMemberQueryConfig
      ),
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/sellers/:id/members/invites",
    middlewares: [
      requirePermission("members", "view"),
      ensureSellerIdParamMiddleware,
      restrictVendorFields(VENDOR_CROSS_SELLER_FIELD_SEGMENTS),
      validateAndTransformQuery(
        VendorGetSellersParams,
        QueryConfig.listVendorMemberInvitesQueryConfig
      ),
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/sellers/:id/members",
    middlewares: [
      requirePermission("members", "view"),
      ensureSellerIdParamMiddleware,
      restrictVendorFields(VENDOR_CROSS_SELLER_FIELD_SEGMENTS),
      validateAndTransformQuery(
        VendorGetSellerMembersParams,
        QueryConfig.listVendorMembersQueryConfig
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/sellers/:id/members",
    middlewares: [
      requirePermission("members", "edit"),
      ensureSellerIdParamMiddleware,
      validateAndTransformBody(VendorInviteMember),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/sellers/:id/members/:member_id",
    middlewares: [
      requirePermission("members", "edit"),
      ensureSellerIdParamMiddleware,
      ensureSellerMemberParamMiddleware,
      validateAndTransformBody(VendorUpdateMemberRole),
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/sellers/:id/members/:member_id",
    middlewares: [
      requirePermission("members", "manage"),
      ensureSellerIdParamMiddleware,
      ensureSellerMemberParamMiddleware,
    ],
  },
]
