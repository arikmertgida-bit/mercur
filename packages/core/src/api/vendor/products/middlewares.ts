import { requirePermission } from "../../utils"
import { requireSellerOwned } from "../../utils/require-seller-owned"
import {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaResponse,
  MiddlewareRoute,
} from "@medusajs/framework/http"
import {
  validateAndTransformBody,
  validateAndTransformQuery,
} from "@medusajs/framework"

import { getSellerVisibleProductIds } from "./helpers"
import {
  fetchPriceListProductGroups,
  validateSellerPriceList,
} from "../price-lists/helpers"
import {
  vendorProductQueryConfig,
  vendorProductVariantQueryConfig,
} from "./query-config"
import {
  VendorAddProductVariant,
  VendorBatchProductAttributes,
  VendorCancelProductChange,
  VendorCreateProduct,
  VendorGetProductParams,
  VendorGetProductsParams,
  VendorGetProductVariantParams,
  VendorGetProductVariantsParams,
  VendorUpdateProduct,
  VendorUpdateProductVariant,
} from "./validators"
import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"
import { getSellerId } from "../../utils/seller-context"
import { assertSellerImageUrls } from "../../utils/seller-upload"
import { AndQueryFilter } from "../../../utils/query-filter"

/**
 * Tags, types, categories and collections are platform records; a product
 * may only use the ones an admin created or accepted.
 */
const requireVisibleCatalogRecords = [
  requireSellerOwned({ entity: "product_tag", from: "body.tags[].id" }),
  requireSellerOwned({ entity: "product_type", from: "body.type_id" }),
  requireSellerOwned({ entity: "product_category", from: "body.categories[].id" }),
  requireSellerOwned({ entity: "product_collection", from: "body.collection_id" }),
]

const applySellerProductLinkFilter = async (
  req: AuthenticatedMedusaRequest<never, AndQueryFilter>,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const sellerId = getSellerId(req)

  const visibleProductIds = await getSellerVisibleProductIds(req.scope, sellerId)

  req.filterableFields ??= {}
  const existingAnd = req.filterableFields.$and ?? []
  req.filterableFields.$and = [...existingAnd, { id: visibleProductIds }]

  return next()
}

type PriceListIdFilter = { price_list_id?: string | string[] }

/**
 * `price_list_id` is not a product column: it is resolved to the products that
 * have a price in the seller's own list(s).
 */
const applyPriceListFilter = async (
  req: AuthenticatedMedusaRequest<never, AndQueryFilter & PriceListIdFilter>,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const priceListId = req.filterableFields?.price_list_id

  if (!priceListId) {
    return next()
  }

  try {
    const sellerId = getSellerId(req)
    const productIds = await Promise.all(
      [priceListId].flat().map(async (id) => {
        await validateSellerPriceList(req.scope, sellerId, id)
        const groups = await fetchPriceListProductGroups(id, req.scope)
        return groups.map((group) => group.product_id)
      })
    )

    delete req.filterableFields.price_list_id
    const existingAnd = req.filterableFields.$and ?? []
    req.filterableFields.$and = [
      ...existingAnd,
      { id: Array.from(new Set(productIds.flat())) },
    ]
  } catch (error) {
    return next(error)
  }

  return next()
}

const ensureProductVisibleToSeller = async (
  req: AuthenticatedMedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const sellerId = getSellerId(req)
  const productId = req.params.id

  const visibleProductIds = await getSellerVisibleProductIds(req.scope, sellerId)

  if (!visibleProductIds.includes(productId)) {
    return next(
      new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `Product with id ${productId} was not found`
      )
    )
  }

  return next()
}

const ensureVariantBelongsToProduct = async (
  req: AuthenticatedMedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)

  const {
    data: [variant],
  } = await query.graph({
    entity: "variant",
    fields: ["id"],
    filters: { id: req.params.variant_id, product_id: req.params.id },
  })

  if (!variant) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Variant with id ${req.params.variant_id} was not found`
    )
  }

  return next()
}

type ImageCarryingBody = {
  thumbnail?: string | null
  images?: ReadonlyArray<{ url: string }> | { add?: string[]; remove?: string[] }
  variants?: ReadonlyArray<{ thumbnail?: string | null }>
}

const ensureOwnImageUrls = async (
  req: AuthenticatedMedusaRequest<ImageCarryingBody>,
  _res: MedusaResponse,
  next: MedusaNextFunction
) => {
  const body = req.validatedBody
  const images = Array.isArray(body.images) ? body.images : []

  try {
    await assertSellerImageUrls(req.scope, getSellerId(req), [
      body.thumbnail,
      ...images.map((image) => image.url),
      ...(body.variants ?? []).map((variant) => variant.thumbnail),
    ])
  } catch (error) {
    return next(error)
  }

  return next()
}

export const vendorProductsMiddlewares: MiddlewareRoute[] = [
  {
    method: ["GET"],
    matcher: "/vendor/products/:id/preview",
    middlewares: [
      requirePermission("products", "view"),
      ensureProductVisibleToSeller,
    ],
  },
  {
    method: ["GET"],
    matcher: "/vendor/products",
    middlewares: [
      requirePermission("products", "view"),
      validateAndTransformQuery(
        VendorGetProductsParams,
        vendorProductQueryConfig.list
      ),
      applySellerProductLinkFilter,
      applyPriceListFilter,
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/products",
    middlewares: [
      requirePermission("products", "edit"),
      validateAndTransformBody(VendorCreateProduct),
      requireSellerOwned({
        entity: "shipping_profile",
        from: "body.shipping_profile_id",
      }),
      requireSellerOwned({
        entity: "stock_location",
        from: "body.variants[].inventory[].location_id",
      }),
      requireSellerOwned({
        entity: "product_attribute",
        from: "body.attributes[].id",
      }),
      requireSellerOwned({
        entity: "product_attribute_value",
        from: "body.attributes[].value_ids[]",
      }),
      ...requireVisibleCatalogRecords,
      ensureOwnImageUrls,
      validateAndTransformQuery(
        VendorGetProductParams,
        vendorProductQueryConfig.retrieve
      ),
    ],
  },

  {
    method: ["GET"],
    matcher: "/vendor/products/:id",
    middlewares: [
      requirePermission("products", "view"),
      ensureProductVisibleToSeller,
      validateAndTransformQuery(
        VendorGetProductParams,
        vendorProductQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/products/:id",
    middlewares: [
      requirePermission("products", "edit"),
      ensureProductVisibleToSeller,
      validateAndTransformBody(VendorUpdateProduct),
      requireSellerOwned({
        entity: "shipping_profile",
        from: "body.shipping_profile_id",
      }),
      ...requireVisibleCatalogRecords,
      requireSellerOwned({
        entity: "product_image",
        from: "body.images[].id",
        within: "params.id",
      }),
      requireSellerOwned({
        entity: "product_variant_of_product",
        from: "body.variants[].id",
        within: "params.id",
      }),
      ensureOwnImageUrls,
      validateAndTransformQuery(
        VendorGetProductParams,
        vendorProductQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/products/:id",
    middlewares: [
      requirePermission("products", "manage"),
      ensureProductVisibleToSeller,
    ],
  },

  {
    method: ["POST"],
    matcher: "/vendor/products/:id/cancel",
    middlewares: [
      requirePermission("products", "edit"),
      ensureProductVisibleToSeller,
      validateAndTransformBody(VendorCancelProductChange)],
  },

  {
    method: ["GET"],
    matcher: "/vendor/products/:id/variants",
    middlewares: [
      requirePermission("products", "view"),
      ensureProductVisibleToSeller,
      validateAndTransformQuery(
        VendorGetProductVariantsParams,
        vendorProductVariantQueryConfig.list
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/products/:id/variants",
    middlewares: [
      requirePermission("products", "edit"),
      ensureProductVisibleToSeller,
      validateAndTransformBody(VendorAddProductVariant),
      requireSellerOwned({
        entity: "stock_location",
        from: "body.inventory[].location_id",
      }),
      ensureOwnImageUrls,
      validateAndTransformQuery(
        VendorGetProductParams,
        vendorProductQueryConfig.retrieve
      ),
    ],
  },

  {
    method: ["GET"],
    matcher: "/vendor/products/:id/variants/:variant_id",
    middlewares: [
      requirePermission("products", "view"),
      ensureProductVisibleToSeller,
      validateAndTransformQuery(
        VendorGetProductVariantParams,
        vendorProductVariantQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["POST"],
    matcher: "/vendor/products/:id/variants/:variant_id",
    middlewares: [
      requirePermission("products", "edit"),
      ensureProductVisibleToSeller,
      ensureVariantBelongsToProduct,
      validateAndTransformBody(VendorUpdateProductVariant),
      requireSellerOwned({
        entity: "variant_price",
        from: "body.prices[].id",
        within: "params.variant_id",
      }),
      requireSellerOwned({
        entity: "product_image",
        from: ["body.images.add[]", "body.images.remove[]"],
        within: "params.id",
      }),
      ensureOwnImageUrls,
      validateAndTransformQuery(
        VendorGetProductParams,
        vendorProductQueryConfig.retrieve
      ),
    ],
  },
  {
    method: ["DELETE"],
    matcher: "/vendor/products/:id/variants/:variant_id",
    middlewares: [
      requirePermission("products", "manage"),
      ensureProductVisibleToSeller,
      ensureVariantBelongsToProduct],
  },

  {
    method: ["POST"],
    matcher: "/vendor/products/:id/attributes/batch",
    middlewares: [
      requirePermission("products", "edit"),
      ensureProductVisibleToSeller,
      validateAndTransformBody(VendorBatchProductAttributes),
      requireSellerOwned({
        entity: "product_attribute",
        from: ["body.add[].id", "body.update[].id", "body.remove[]"],
        within: "params.id",
      }),
      requireSellerOwned({
        entity: "product_attribute_value",
        from: [
          "body.add[].value_ids[]",
          "body.update[].value_ids[]",
          "body.update[].add[]",
          "body.update[].remove[]",
        ],
        within: "params.id",
      }),
      validateAndTransformQuery(
        VendorGetProductParams,
        vendorProductQueryConfig.retrieve
      ),
    ],
  },
]
