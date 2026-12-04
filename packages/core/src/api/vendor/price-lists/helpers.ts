import {
  MedusaContainer,
  PriceListDTO,
  PriceListRuleDTO,
} from "@medusajs/framework/types"
import {
  buildPriceListRules,
  buildPriceSetRules,
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"
import { HttpTypes } from "@mercurjs/types"
import { z } from "zod"

import { parseGraphRow, parseGraphRows } from "../../../utils/graph-rows"
import {
  PriceListCorePrice,
  PriceListGraphPrice,
  TransformedPriceList,
  toHttpPriceList,
} from "../../../utils/http-price-list"

const PriceSetIdRowSchema = z.object({ price_set_id: z.string() })
const PriceIdRowSchema = z.object({ id: z.string() })
const VariantProductRefSchema = z.object({ product_id: z.string() })
const VariantPriceSetRowSchema = z.object({
  price_set: z.object({ id: z.string() }).nullish(),
})

export const validateSellerPriceList = async (
  scope: MedusaContainer,
  sellerId: string,
  priceListId: string
) => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const {
    data: [sellerPriceList],
  } = await query.graph({
    entity: "price_list_seller",
    filters: {
      seller_id: sellerId,
      price_list_id: priceListId,
    },
    fields: ["seller_id", "price_list_id"],
  })

  if (!sellerPriceList) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Price list with id: ${priceListId} was not found`
    )
  }
}

export const fetchPriceList = async (
  id: string,
  scope: MedusaContainer,
  fields: string[]
) => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const { data } = await query.graph({
    entity: "price_list",
    fields,
    filters: { id },
  })
  // Passed through with the requested fields.
  const priceList: PriceListDTO | undefined = data[0]

  if (!priceList) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Price list with id: ${id} was not found`
    )
  }

  return toHttpPriceList(transformPriceList(priceList))
}

type PriceListWithGraphRules = {
  price_list_rules?: PriceListRuleDTO[]
  prices?: PriceListGraphPrice[]
}

// Same shape as Medusa's `buildPriceSetPricesForCore`, which is typed as
// returning untyped records.
const toCorePrices = (prices: PriceListGraphPrice[]): PriceListCorePrice[] =>
  prices.map(({ price_rules, price_set, ...price }) => ({
    ...price,
    variant_id: price_set?.variant?.id ?? undefined,
    rules:
      typeof price_rules === "undefined"
        ? undefined
        : buildPriceSetRules(price_rules || []),
  }))

export const transformPriceList = <T extends PriceListWithGraphRules>(
  priceList: T,
): TransformedPriceList<T> => {
  const { price_list_rules, prices, ...rest } = priceList

  return {
    ...rest,
    ...(price_list_rules && { rules: buildPriceListRules(price_list_rules) }),
    ...(prices && { prices: toCorePrices(prices) }),
  }
}

/**
 * A price-list price has no `variant_id`/`offer_id` column of its own — it's
 * reached only through the variant's `price_set`, the same indirection
 * `fetchPriceListPriceIdsForProduct` resolves in the other direction. Used
 * by the vendor price-list detail page to list (and paginate) the products
 * that have at least one price in this list, with a per-product variant
 * count.
 */
export const fetchPriceListProductGroups = async (
  priceListId: string,
  scope: MedusaContainer
): Promise<HttpTypes.PriceListProductGroupDTO[]> => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const { data: prices } = await query.graph({
    entity: "price",
    filters: { price_list_id: priceListId },
    fields: ["price_set_id"],
  })

  const priceSetIds = Array.from(
    new Set(
      parseGraphRows(PriceSetIdRowSchema, prices).map((p) => p.price_set_id)
    )
  )

  if (!priceSetIds.length) {
    return []
  }

  const { data: variants } = await query.graph({
    entity: "product_variant",
    filters: { price_set: { id: priceSetIds } },
    fields: [
      "product_id",
      "product.title",
      "product.thumbnail",
      "product.status",
      "product.created_at",
      "product.updated_at",
      "product.categories.id",
      "product.categories.name",
      "product.collection.id",
      "product.collection.title",
    ],
  })

  const groups = new Map<string, HttpTypes.PriceListProductGroupDTO>()
  for (const variant of variants) {
    const { product_id } = parseGraphRow(VariantProductRefSchema, variant)
    // Passed through to the response as selected above.
    const product: HttpTypes.PriceListProductGroupDTO["product"] =
      variant.product
    const existing = groups.get(product_id)
    if (existing) {
      existing.variant_count += 1
    } else {
      groups.set(product_id, { product_id, variant_count: 1, product })
    }
  }

  return Array.from(groups.values())
}

export const fetchPriceListPriceIdsForProduct = async (
  priceListId: string,
  productIds: string[],
  scope: MedusaContainer
): Promise<string[]> => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const { data: variants } = await query.graph({
    entity: "product_variant",
    filters: { product_id: productIds },
    fields: ["price_set.id"],
  })

  const priceSetIds: string[] = []
  for (const variant of parseGraphRows(VariantPriceSetRowSchema, variants)) {
    if (variant.price_set?.id) {
      priceSetIds.push(variant.price_set.id)
    }
  }

  if (!priceSetIds.length) {
    return []
  }

  const { data: productPrices } = await query.graph({
    entity: "price",
    filters: {
      price_set_id: priceSetIds,
      price_list_id: priceListId,
    },
    fields: ["id"],
  })

  return parseGraphRows(PriceIdRowSchema, productPrices).map(
    (price) => price.id
  )
}

/**
 * Medusa updates and deletes price-list prices by their own id, without
 * checking which list they belong to. Ids sent through a seller's list must
 * therefore be that list's own prices: another list's price, or a product's
 * regular price, answers 404.
 */
export const validatePriceListPrices = async (
  scope: MedusaContainer,
  priceListId: string,
  priceIds: string[]
): Promise<void> => {
  const ids = Array.from(new Set(priceIds))
  if (!ids.length) {
    return
  }

  const query = scope.resolve(ContainerRegistrationKeys.QUERY)

  const { data } = await query.graph({
    entity: "price",
    filters: { id: ids, price_list_id: priceListId },
    fields: ["id"],
  })

  const own = new Set(parseGraphRows(PriceIdRowSchema, data).map((p) => p.id))
  const foreign = ids.find((id) => !own.has(id))

  if (foreign) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Price with id: ${foreign} was not found`
    )
  }
}

const StoreCurrenciesRowSchema = z.object({
  supported_currencies: z
    .array(z.object({ currency_code: z.string() }))
    .nullish(),
})

/** The currencies the marketplace sells in, lower case. */
export const getStoreCurrencyCodes = async (
  scope: MedusaContainer
): Promise<Set<string>> => {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "store",
    fields: ["supported_currencies.currency_code"],
  })

  const codes = new Set<string>()
  for (const store of parseGraphRows(StoreCurrenciesRowSchema, data)) {
    for (const { currency_code } of store.supported_currencies ?? []) {
      codes.add(currency_code.toLowerCase())
    }
  }
  return codes
}

/**
 * A seller's list price must be in one of the store's currencies: any other
 * code is stored by Medusa as given and never applies to a cart.
 */
export const validateStoreCurrencies = async (
  scope: MedusaContainer,
  currencyCodes: string[]
): Promise<void> => {
  const codes = Array.from(new Set(currencyCodes))
  if (!codes.length) {
    return
  }

  const supported = await getStoreCurrencyCodes(scope)
  const unsupported = codes.find((code) => !supported.has(code.toLowerCase()))

  if (unsupported) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Currency ${unsupported} is not supported by the store`
    )
  }
}
