import type { PriceListCsvTemplateRow } from "../../../common/price-list-csv"

export type TemplateVariantPrice = {
  currency_code: string
  amount: number
  price_list_id: string | null
  rules_count: number | null
}

export type TemplateVariant = {
  id: string
  title: string | null
  sku: string | null
  prices: TemplateVariantPrice[]
}

export type TemplateProduct = {
  title: string
  variants: TemplateVariant[]
}

/** A rule-less price of this price list; region prices stay in the grid. */
export type TemplateListPrice = {
  variant_id: string
  currency_code: string
  amount: number
  min_quantity: number | null
  max_quantity: number | null
}

type BuildTemplateRowsInput = {
  products: TemplateProduct[]
  listPrices: TemplateListPrice[]
  currencyCodes: string[]
}

const regularPriceOf = (
  variant: TemplateVariant,
  currencyCode: string
): number | null =>
  variant.prices.find(
    (price) =>
      price.currency_code === currencyCode &&
      !price.price_list_id &&
      !price.rules_count
  )?.amount ?? null

/**
 * Template rows for the seller's own variants: each of the list's rule-less
 * prices on its own row (one per quantity range), then an empty row for
 * every store currency the variant has no list price in yet.
 */
export const buildPriceListTemplateRows = ({
  products,
  listPrices,
  currencyCodes,
}: BuildTemplateRowsInput): PriceListCsvTemplateRow[] =>
  products.flatMap((product) =>
    product.variants.flatMap((variant) => {
      const base = {
        sku: variant.sku,
        variant_id: variant.id,
        product: product.title,
        variant: variant.title ?? "",
      }
      const own = listPrices.filter((price) => price.variant_id === variant.id)
      const filled = (price: TemplateListPrice): PriceListCsvTemplateRow => ({
        ...base,
        currency_code: price.currency_code,
        regular_price: regularPriceOf(variant, price.currency_code),
        list_price: price.amount,
        min_quantity: price.min_quantity,
        max_quantity: price.max_quantity,
      })

      const storeRows = currencyCodes.flatMap(
        (code): PriceListCsvTemplateRow[] => {
          const inCurrency = own.filter((price) => price.currency_code === code)
          return inCurrency.length
            ? inCurrency.map(filled)
            : [
                {
                  ...base,
                  currency_code: code,
                  regular_price: regularPriceOf(variant, code),
                  list_price: null,
                  min_quantity: null,
                  max_quantity: null,
                },
              ]
        }
      )
      const otherRows = own
        .filter((price) => !currencyCodes.includes(price.currency_code))
        .map(filled)

      return [...storeRows, ...otherRows]
    })
  )
