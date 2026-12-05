import { HttpTypes } from "@medusajs/types"
import i18n, { TFunction } from "i18next"
import { castNumber } from "@lib/cast-number"
import { PriceListDateStatus, PriceListStatus } from "./constants"
import {
  PriceListCreateCurrencyPrice,
  PriceListCreateProductVariantSchema,
  PriceListCreateProductsSchema,
  PriceListUpdateProductVariantsSchema,
  PriceListUpdateProductsSchema,
} from "./schemas"
import type { HttpTypes as VendorHttpTypes } from "@mercurjs/types"
import { z } from "zod"

const CustomerGroupIdsSchema = z.array(z.string())

/** The customer groups a price list is limited to (its `customer.groups.id` rule). */
export const getPriceListCustomerGroupIds = (
  rules: HttpTypes.AdminPriceList["rules"] | undefined
): string[] | undefined => {
  const parsed = CustomerGroupIdsSchema.safeParse(rules?.["customer.groups.id"])

  return parsed.success ? parsed.data : undefined
}

const getValues = (priceList: HttpTypes.AdminPriceList) => {
  const startsAt = priceList.starts_at
  const endsAt = priceList.ends_at

  const isExpired = endsAt ? new Date(endsAt) < new Date() : false
  const isScheduled = startsAt ? new Date(startsAt) > new Date() : false
  const isDraft = priceList.status === PriceListStatus.DRAFT

  return {
    isExpired,
    isScheduled,
    isDraft,
  }
}

export const getPriceListStatus = (
  t: TFunction<"translation">,
  priceList: HttpTypes.AdminPriceList
) => {
  const { isExpired, isScheduled, isDraft } = getValues(priceList)

  let text = t("priceLists.fields.status.options.active")
  let color: "red" | "grey" | "orange" | "green" = "green"
  let status: string = PriceListStatus.ACTIVE

  if (isDraft) {
    color = "grey"
    text = t("priceLists.fields.status.options.draft")
    status = PriceListStatus.DRAFT
  }

  if (isExpired) {
    color = "red"
    text = t("priceLists.fields.status.options.expired")
    status = PriceListDateStatus.EXPIRED
  }

  if (isScheduled) {
    color = "orange"
    text = t("priceLists.fields.status.options.scheduled")
    status = PriceListDateStatus.SCHEDULED
  }

  return {
    color,
    text,
    status,
  }
}

export const isProductRow = (
  row: VendorHttpTypes.VendorProduct | VendorHttpTypes.VendorProductVariantResponse["variant"]
): row is VendorHttpTypes.VendorProduct => {
  return "variants" in row
}

const extractPricesFromVariants = (
  variantId: string,
  variant: PriceListCreateProductVariantSchema,
  regions: HttpTypes.AdminRegion[]
) => {
  const extractPriceDetails = (
    amount: NonNullable<PriceListCreateCurrencyPrice["amount"]>,
    priceType: "region" | "currency",
    id: string
  ) => {
    const currencyCode =
      priceType === "currency"
        ? id
        : regions.find((r) => r.id === id)?.currency_code

    if (!currencyCode) {
      throw new Response(
        JSON.stringify({ message: i18n.t("validation.currencyCodeNotFound") }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      )
    }

    return {
      amount: castNumber(amount),
      ...(priceType === "region" ? { rules: { region_id: id } } : {}),
      currency_code: currencyCode,
      variant_id: variantId,
    }
  }

  const currencyPrices = Object.entries(variant.currency_prices || {}).flatMap(
    ([currencyCode, currencyPrice]) => {
      const amount = currencyPrice?.amount
      return amount ? [extractPriceDetails(amount, "currency", currencyCode)] : []
    }
  )

  const regionPrices = Object.entries(variant.region_prices || {}).flatMap(
    ([regionId, regionPrice]) => {
      const amount = regionPrice?.amount
      return amount ? [extractPriceDetails(amount, "region", regionId)] : []
    }
  )

  return [...currencyPrices, ...regionPrices]
}

export const exctractPricesFromProducts = (
  products: PriceListCreateProductsSchema,
  regions: HttpTypes.AdminRegion[]
) => {
  return Object.values(products).flatMap(({ variants }) =>
    Object.entries(variants).flatMap(([variantId, variant]) =>
      extractPricesFromVariants(variantId, variant, regions)
    )
  )
}

const emptyVariantPrices = (): PriceListUpdateProductVariantsSchema[string] => ({
  currency_prices: {},
  region_prices: {},
})

/** The price grid's starting values: every variant of `products` with the list's current prices. */
export const initPriceListPricesRecord = (
  priceList: {
    prices?: Pick<
      HttpTypes.AdminPriceListPrice,
      "id" | "variant_id" | "currency_code" | "amount" | "rules"
    >[]
  },
  products: { id: string; variants?: { id: string }[] | null }[]
): PriceListUpdateProductsSchema => {
  const record: PriceListUpdateProductsSchema = {}

  const variantPrices = priceList.prices?.reduce<PriceListUpdateProductVariantsSchema>((variants, price) => {
    const variantObject = variants[price.variant_id] || emptyVariantPrices()

    const regionId = price.rules?.region_id

    if (typeof regionId === "string" && regionId) {
      variantObject.region_prices = {
        ...variantObject.region_prices,
        [regionId]: {
          amount: price.amount.toString(),
          id: price.id,
        },
      }
    } else {
      variantObject.currency_prices = {
        ...variantObject.currency_prices,
        [price.currency_code]: {
          amount: price.amount.toString(),
          id: price.id,
        },
      }
    }

    variants[price.variant_id] = variantObject
    return variants
  }, {})

  for (const product of products) {
    record[product.id] = {
      variants:
        product.variants?.reduce<PriceListUpdateProductVariantsSchema>((variants, variant) => {
          variants[variant.id] = variantPrices?.[variant.id] || emptyVariantPrices()

          return variants
        }, {}) || {},
    }
  }

  return record
}
