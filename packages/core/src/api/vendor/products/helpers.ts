import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { z } from "zod"

import { parseGraphRows } from "../../../utils/graph-rows"

const ProductSellerLinkRowSchema = z.object({
  product_id: z.string().nullable(),
})

/**
 * Products visible to this seller: exactly those linked to it through
 * `product_seller`. Every product has one store (the vendor create route and
 * CSV import link it on creation); who created it does not matter, so a
 * product an admin moved to another store disappears from the old one.
 */
export const getSellerVisibleProductIds = async (
  scope: MedusaContainer,
  sellerId: string
): Promise<string[]> => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const { data: links } = await query.graph({
    entity: "product_seller",
    fields: ["product_id"],
    filters: { seller_id: sellerId },
  })

  const productIds = new Set<string>()
  for (const link of parseGraphRows(ProductSellerLinkRowSchema, links)) {
    if (link.product_id) {
      productIds.add(link.product_id)
    }
  }

  return Array.from(productIds)
}

export const getProductStatus = async (
  scope: MedusaContainer,
  productId: string
): Promise<{ id: string; status: string } | undefined> => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const {
    data: [product],
  } = await query.graph({
    entity: "product",
    fields: ["id", "status"],
    filters: { id: productId },
  })

  return product
}

export const ensureSellerOwnsProduct = async (
  scope: MedusaContainer,
  sellerId: string,
  productIds: string[]
): Promise<void> => {
  if (!productIds.length) {
    return
  }

  const visibleProductIds = new Set(
    await getSellerVisibleProductIds(scope, sellerId)
  )
  const missingProductId = productIds.find((id) => !visibleProductIds.has(id))

  if (missingProductId) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Product with id ${missingProductId} was not found`
    )
  }
}

const VariantProductRowSchema = z.object({
  id: z.string(),
  product_id: z.string().nullish(),
})

/**
 * A variant belongs to the store of its product. An unknown variant and a
 * variant of another store's product answer the same 404.
 */
export const ensureSellerOwnsVariants = async (
  scope: MedusaContainer,
  sellerId: string,
  variantIds: string[]
): Promise<void> => {
  const ids = Array.from(new Set(variantIds))
  if (!ids.length) {
    return
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const { data } = await query.graph({
    entity: "product_variant",
    fields: ["id", "product_id"],
    filters: { id: ids },
  })

  const productByVariant = new Map(
    parseGraphRows(VariantProductRowSchema, data).map((row) => [
      row.id,
      row.product_id ?? null,
    ])
  )
  const visibleProductIds = new Set(
    await getSellerVisibleProductIds(scope, sellerId)
  )
  const foreignVariantId = ids.find((id) => {
    const productId = productByVariant.get(id)
    return !productId || !visibleProductIds.has(productId)
  })

  if (foreignVariantId) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Variant with id ${foreignVariantId} was not found`
    )
  }
}

const notFound = (label: string, id: string): MedusaError =>
  new MedusaError(MedusaError.Types.NOT_FOUND, `${label} with id ${id} was not found`)

const firstMissing = (ids: string[], found: Set<string>): string | undefined =>
  Array.from(new Set(ids)).find((id) => !found.has(id))

const ProductImagesRowSchema = z.object({
  images: z.array(z.object({ id: z.string() })).nullish(),
})

/**
 * Image ids in a product or variant update must be images of that product:
 * Medusa moves an image named by id onto the product being updated, and
 * links any image to a variant without checking its product.
 */
export const validateProductImages = async (
  scope: MedusaContainer,
  productId: string,
  imageIds: string[]
): Promise<void> => {
  if (!imageIds.length) {
    return
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: ["images.id"],
    filters: { id: productId },
  })

  const found = new Set(
    parseGraphRows(ProductImagesRowSchema, data).flatMap((row) =>
      (row.images ?? []).map((image) => image.id)
    )
  )
  const missing = firstMissing(imageIds, found)

  if (missing) {
    throw notFound("Product image", missing)
  }
}

const VariantIdRowSchema = z.object({ id: z.string() })

/** Variant ids in a product update must be variants of that product. */
export const validateProductVariantsOfProduct = async (
  scope: MedusaContainer,
  productId: string,
  variantIds: string[]
): Promise<void> => {
  if (!variantIds.length) {
    return
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product_variant",
    fields: ["id"],
    filters: { id: Array.from(new Set(variantIds)), product_id: productId },
  })

  const found = new Set(parseGraphRows(VariantIdRowSchema, data).map((row) => row.id))
  const missing = firstMissing(variantIds, found)

  if (missing) {
    throw notFound("Variant", missing)
  }
}

const VariantPricesRowSchema = z.object({
  price_set: z
    .object({
      prices: z
        .array(z.object({ id: z.string(), price_list_id: z.string().nullish() }))
        .nullish(),
    })
    .nullish(),
})

/**
 * Price ids in a variant update must be the variant's own prices (not a
 * price list's): any other id would be sent to the pricing module as a new
 * price with an id that already exists.
 */
export const validateVariantPrices = async (
  scope: MedusaContainer,
  variantId: string,
  priceIds: string[]
): Promise<void> => {
  if (!priceIds.length) {
    return
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product_variant",
    fields: ["price_set.prices.id", "price_set.prices.price_list_id"],
    filters: { id: variantId },
  })

  const found = new Set(
    parseGraphRows(VariantPricesRowSchema, data).flatMap((row) =>
      (row.price_set?.prices ?? [])
        .filter((price) => !price.price_list_id)
        .map((price) => price.id)
    )
  )
  const missing = firstMissing(priceIds, found)

  if (missing) {
    throw notFound("Price", missing)
  }
}
