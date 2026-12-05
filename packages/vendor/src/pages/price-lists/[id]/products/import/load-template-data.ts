import { z } from "zod"

import { sdk } from "../../../../../lib/client"
import type {
  TemplateListPrice,
  TemplateProduct,
} from "./build-template-rows"

const PAGE_SIZE = 100

const PRODUCT_FIELDS = [
  "id",
  "title",
  "variants.id",
  "variants.title",
  "variants.sku",
  "variants.prices.currency_code",
  "variants.prices.amount",
  "variants.prices.price_list_id",
  "variants.prices.rules_count",
].join(",")

const PRICE_FIELDS = [
  "id",
  "currency_code",
  "amount",
  "min_quantity",
  "max_quantity",
  "rules_count",
  "price_set.variant.id",
].join(",")

const ProductPageSchema = z.object({
  count: z.number(),
  products: z.array(
    z.object({
      title: z.string(),
      variants: z
        .array(
          z.object({
            id: z.string(),
            title: z.string().nullish().transform((v) => v ?? null),
            sku: z.string().nullish().transform((v) => v ?? null),
            prices: z
              .array(
                z.object({
                  currency_code: z.string(),
                  amount: z.number(),
                  price_list_id: z.string().nullish().transform((v) => v ?? null),
                  rules_count: z.number().nullish().transform((v) => v ?? null),
                })
              )
              .nullish()
              .transform((v) => v ?? []),
          })
        )
        .nullish()
        .transform((v) => v ?? []),
    })
  ),
})

const PricePageSchema = z.object({
  count: z.number(),
  prices: z.array(
    z.object({
      currency_code: z.string(),
      amount: z.number(),
      min_quantity: z.number().nullish().transform((v) => v ?? null),
      max_quantity: z.number().nullish().transform((v) => v ?? null),
      rules_count: z.number().nullish().transform((v) => v ?? null),
      price_set: z
        .object({ variant: z.object({ id: z.string() }).nullish() })
        .nullish(),
    })
  ),
})

const offsetsAfterFirst = (count: number): number[] =>
  Array.from(
    { length: Math.max(0, Math.ceil(count / PAGE_SIZE) - 1) },
    (_, index) => (index + 1) * PAGE_SIZE
  )

const loadProducts = async (): Promise<TemplateProduct[]> => {
  const page = async (
    offset: number
  ): Promise<z.infer<typeof ProductPageSchema>> =>
    ProductPageSchema.parse(
      await sdk.vendor.products.query({
        fields: PRODUCT_FIELDS,
        limit: PAGE_SIZE,
        offset,
        order: "created_at",
      })
    )
  const first = await page(0)
  const rest = await Promise.all(offsetsAfterFirst(first.count).map(page))
  return [first, ...rest].flatMap((p) => p.products)
}

const loadListPrices = async (
  priceListId: string
): Promise<TemplateListPrice[]> => {
  const page = async (
    offset: number
  ): Promise<z.infer<typeof PricePageSchema>> =>
    PricePageSchema.parse(
      await sdk.vendor.priceLists.$id.prices.query({
        $id: priceListId,
        fields: PRICE_FIELDS,
        limit: PAGE_SIZE,
        offset,
      })
    )
  const first = await page(0)
  const rest = await Promise.all(offsetsAfterFirst(first.count).map(page))
  return [first, ...rest]
    .flatMap((p) => p.prices)
    .flatMap((price): TemplateListPrice[] => {
      const variantId = price.price_set?.variant?.id
      if (!variantId || price.rules_count) {
        return []
      }
      return [
        {
          variant_id: variantId,
          currency_code: price.currency_code,
          amount: price.amount,
          min_quantity: price.min_quantity,
          max_quantity: price.max_quantity,
        },
      ]
    })
}

/** The seller's variants and this list's rule-less prices, every page. */
export const loadTemplateData = async (
  priceListId: string
): Promise<{ products: TemplateProduct[]; listPrices: TemplateListPrice[] }> => {
  const [products, listPrices] = await Promise.all([
    loadProducts(),
    loadListPrices(priceListId),
  ])
  return { products, listPrices }
}
