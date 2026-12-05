import { describe, expect, it } from "vitest"
import { z } from "zod"

import { PriceListUpdateProductsSchema } from "../schemas"
import { initPriceListPricesRecord } from "../utils"

const GridSchema = z.object({ products: PriceListUpdateProductsSchema })

const priceList = {
  prices: [
    { id: "price_1", variant_id: "variant_1", currency_code: "try", amount: 100, rules: {} },
  ],
}
const products = [
  { id: "prod_1", variants: [{ id: "variant_1" }, { id: "variant_2" }] },
]

// The vendor grid has no region columns, so nothing else creates region_prices:
// a variant without it failed the form schema and Save sent no request.
describe("price grid starting values", () => {
  it("pass the grid schema for variants with and without prices", () => {
    const record = initPriceListPricesRecord(priceList, products)

    expect(GridSchema.safeParse({ products: record }).success).toBe(true)
  })

  it("keep the list's prices and leave other variants empty", () => {
    expect(initPriceListPricesRecord(priceList, products)).toEqual({
      prod_1: {
        variants: {
          variant_1: {
            currency_prices: { try: { amount: "100", id: "price_1" } },
            region_prices: {},
          },
          variant_2: { currency_prices: {}, region_prices: {} },
        },
      },
    })
  })
})
