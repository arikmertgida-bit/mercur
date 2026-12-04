import { requirePermission } from "../../utils"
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
import { createBatchBody, createLinkBody } from "@medusajs/medusa/api/utils/validators"
import { z } from "zod"

import * as QueryConfig from "./query-config"
import {
  VendorCreatePriceList,
  VendorCreatePriceListPrice,
  VendorGetPriceListParams,
  VendorGetPriceListPricesParams,
  VendorGetPriceListProductsParams,
  VendorGetPriceListsParams,
  VendorImportPriceListPrices,
  VendorUpdatePriceList,
  VendorUpdatePriceListPrice,
} from "./validators"
import { getSellerId } from "../../utils/seller-context"
import { requireSellerOwned } from "../../utils/require-seller-owned"
import { validateStoreCurrencies } from "./helpers"

const CurrencyEntrySchema = z.object({ currency_code: z.string().optional() })
const PriceCurrenciesBodySchema = z.object({
  prices: z.array(CurrencyEntrySchema).optional(),
  create: z.array(CurrencyEntrySchema).optional(),
  update: z.array(CurrencyEntrySchema).optional(),
})

/** Rejects a price in a currency the store does not sell in (400). */
const requireStoreCurrencies = async (
  req: AuthenticatedMedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  try {
    const body = PriceCurrenciesBodySchema.parse(req.validatedBody)
    const codes = [
      ...(body.prices ?? []),
      ...(body.create ?? []),
      ...(body.update ?? []),
    ].flatMap(({ currency_code }) => (currency_code ? [currency_code] : []))
    await validateStoreCurrencies(req.scope, codes)
    return next()
  } catch (error) {
    return next(error)
  }
}

const applySellerPriceListLinkFilter = (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) => {
  req.filterableFields.seller_id = getSellerId(req)

  return maybeApplyLinkFilter({
    entryPoint: "price_list_seller",
    resourceId: "price_list_id",
    filterableField: "seller_id",
  })(req, res, next)
}

export const vendorPriceListsMiddlewares: MiddlewareRoute[] = [
  {
    method: ["GET"],
    matcher: "/vendor/price-lists",
    middlewares: [
      requirePermission("price_lists", "view"),
      validateAndTransformQuery(
        VendorGetPriceListsParams,
        QueryConfig.listPriceListQueryConfig
      ),
      applySellerPriceListLinkFilter,
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/price-lists/:id",
    middlewares: [
      requirePermission("price_lists", "view"),
      requireSellerOwned({ entity: "price_list", from: "params.id" }),
      validateAndTransformQuery(
        VendorGetPriceListParams,
        QueryConfig.retrievePriceListQueryConfig
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/price-lists",
    middlewares: [
      requirePermission("price_lists", "edit"),
      validateAndTransformBody(VendorCreatePriceList),
      requireSellerOwned({
        entity: "product_variant",
        from: "body.prices[].variant_id",
      }),
      requireStoreCurrencies,
      validateAndTransformQuery(
        VendorGetPriceListParams,
        QueryConfig.retrievePriceListQueryConfig
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/price-lists/:id",
    middlewares: [
      requirePermission("price_lists", "edit"),
      requireSellerOwned({ entity: "price_list", from: "params.id" }),
      validateAndTransformBody(VendorUpdatePriceList),
      validateAndTransformQuery(
        VendorGetPriceListParams,
        QueryConfig.retrievePriceListQueryConfig
      ),
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/price-lists/:id",
    middlewares: [
      requirePermission("price_lists", "manage"),
      requireSellerOwned({ entity: "price_list", from: "params.id" }),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/price-lists/:id/products",
    middlewares: [
      requirePermission("price_lists", "edit"),
      requireSellerOwned({ entity: "price_list", from: "params.id" }),
      validateAndTransformBody(createLinkBody()),
      requireSellerOwned({
        entity: "product",
        from: ["body.add[]", "body.remove[]"],
      }),
      validateAndTransformQuery(
        VendorGetPriceListParams,
        QueryConfig.retrievePriceListQueryConfig
      ),
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/price-lists/:id/products",
    middlewares: [
      requirePermission("price_lists", "view"),
      requireSellerOwned({ entity: "price_list", from: "params.id" }),
      validateAndTransformQuery(
        VendorGetPriceListProductsParams,
        QueryConfig.listPriceListProductsQueryConfig
      ),
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/price-lists/:id/prices",
    middlewares: [
      requirePermission("price_lists", "view"),
      requireSellerOwned({ entity: "price_list", from: "params.id" }),
      validateAndTransformQuery(
        VendorGetPriceListPricesParams,
        QueryConfig.listPriceListPriceQueryConfig
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/price-lists/:id/prices/batch",
    middlewares: [
      requirePermission("price_lists", "edit"),
      requireSellerOwned({ entity: "price_list", from: "params.id" }),
      validateAndTransformBody(
        createBatchBody(VendorCreatePriceListPrice, VendorUpdatePriceListPrice)
      ),
      requireSellerOwned({
        entity: "product_variant",
        from: ["body.create[].variant_id", "body.update[].variant_id"],
      }),
      requireSellerOwned({
        entity: "price_list_price",
        from: ["body.update[].id", "body.delete[]"],
        within: "params.id",
      }),
      requireStoreCurrencies,
      validateAndTransformQuery(
        VendorGetPriceListParams,
        QueryConfig.listPriceListPriceQueryConfig
      ),
    ],
  },
  {
    // Up to 5000 rows: more than the 100 kB default body limit.
    method: ["POST"],
    matcher: "/vendor/price-lists/:id/prices/import",
    bodyParser: { sizeLimit: "4mb" },
    middlewares: [
      requirePermission("price_lists", "edit"),
      requireSellerOwned({ entity: "price_list", from: "params.id" }),
      validateAndTransformBody(VendorImportPriceListPrices),
    ],
  },
]
