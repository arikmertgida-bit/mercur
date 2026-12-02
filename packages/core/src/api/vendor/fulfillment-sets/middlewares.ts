import { requirePermission } from "../../utils"
import { requireSellerOwned } from "../../utils/require-seller-owned"
import { MiddlewareRoute } from "@medusajs/framework/http"
import {
  validateAndTransformBody,
  validateAndTransformQuery,
} from "@medusajs/framework"

import {
  vendorFulfillmentSetQueryConfig,
  vendorServiceZoneQueryConfig,
} from "./query-config"
import {
  VendorCreateServiceZone,
  VendorFulfillmentSetParams,
  VendorServiceZoneParams,
  VendorUpdateServiceZone,
} from "./validators"

const ownFulfillmentSet = requireSellerOwned({
  entity: "fulfillment_set",
  from: "params.id",
})

const zoneOfFulfillmentSet = requireSellerOwned({
  entity: "fulfillment_set_service_zone",
  from: "params.zone_id",
  within: "params.id",
})

export const vendorFulfillmentSetsMiddlewares: MiddlewareRoute[] = [
  {
    method: ["DELETE"],
    matcher: "/vendor/fulfillment-sets/:id",
    middlewares: [
      requirePermission("fulfillment_sets", "manage"),
      ownFulfillmentSet,
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/fulfillment-sets/:id/service-zones",
    middlewares: [
      requirePermission("fulfillment_sets", "edit"),
      ownFulfillmentSet,
      validateAndTransformBody(VendorCreateServiceZone),
      validateAndTransformQuery(
        VendorFulfillmentSetParams,
        vendorFulfillmentSetQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/fulfillment-sets/:id/service-zones/:zone_id",
    middlewares: [
      requirePermission("fulfillment_sets", "view"),
      ownFulfillmentSet,
      zoneOfFulfillmentSet,
      validateAndTransformQuery(
        VendorServiceZoneParams,
        vendorServiceZoneQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/fulfillment-sets/:id/service-zones/:zone_id",
    middlewares: [
      requirePermission("fulfillment_sets", "edit"),
      ownFulfillmentSet,
      zoneOfFulfillmentSet,
      validateAndTransformBody(VendorUpdateServiceZone),
      requireSellerOwned({
        entity: "geo_zone",
        from: "body.geo_zones[].id",
        within: "params.zone_id",
      }),
      validateAndTransformQuery(
        VendorFulfillmentSetParams,
        vendorFulfillmentSetQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/fulfillment-sets/:id/service-zones/:zone_id",
    middlewares: [
      requirePermission("fulfillment_sets", "manage"),
      ownFulfillmentSet,
      zoneOfFulfillmentSet,
      validateAndTransformQuery(
        VendorFulfillmentSetParams,
        vendorFulfillmentSetQueryConfig.retrieve
      ),
    ],
  },
]
