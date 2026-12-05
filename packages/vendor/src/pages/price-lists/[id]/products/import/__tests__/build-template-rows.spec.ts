import { describe, expect, it } from "vitest"

import { buildPriceListTemplateRows } from "../build-template-rows"

const product = {
  title: "Zeytinyağı",
  variants: [
    {
      id: "variant_1",
      title: "1 L",
      sku: "ZY-1",
      prices: [
        { currency_code: "try", amount: 300, price_list_id: null, rules_count: 0 },
        { currency_code: "try", amount: 280, price_list_id: "plist_other", rules_count: 0 },
        { currency_code: "try", amount: 290, price_list_id: null, rules_count: 1 },
        { currency_code: "eur", amount: 9, price_list_id: null, rules_count: 0 },
      ],
    },
    {
      id: "variant_2",
      title: "5 L",
      sku: null,
      prices: [],
    },
  ],
}

describe("buildPriceListTemplateRows", () => {
  it("gives every variant one row per store currency with its regular price", () => {
    const rows = buildPriceListTemplateRows({
      products: [product],
      listPrices: [],
      currencyCodes: ["try"],
    })

    expect(rows).toEqual([
      {
        sku: "ZY-1",
        variant_id: "variant_1",
        product: "Zeytinyağı",
        variant: "1 L",
        currency_code: "try",
        regular_price: 300,
        list_price: null,
        min_quantity: null,
        max_quantity: null,
      },
      {
        sku: null,
        variant_id: "variant_2",
        product: "Zeytinyağı",
        variant: "5 L",
        currency_code: "try",
        regular_price: null,
        list_price: null,
        min_quantity: null,
        max_quantity: null,
      },
    ])
  })

  it("fills the list's rule-less prices, one row for each quantity range", () => {
    const rows = buildPriceListTemplateRows({
      products: [product],
      listPrices: [
        { variant_id: "variant_1", currency_code: "try", amount: 250, min_quantity: null, max_quantity: 9 },
        { variant_id: "variant_1", currency_code: "try", amount: 230, min_quantity: 10, max_quantity: null },
      ],
      currencyCodes: ["try"],
    })

    expect(
      rows
        .filter((row) => row.variant_id === "variant_1")
        .map((row) => [row.list_price, row.min_quantity, row.max_quantity, row.regular_price])
    ).toEqual([
      [250, null, 9, 300],
      [230, 10, null, 300],
    ])
  })

  it("adds a row for a list price in a currency the store list does not name", () => {
    const rows = buildPriceListTemplateRows({
      products: [product],
      listPrices: [
        { variant_id: "variant_1", currency_code: "eur", amount: 8, min_quantity: null, max_quantity: null },
      ],
      currencyCodes: ["try"],
    })

    expect(
      rows
        .filter((row) => row.variant_id === "variant_1")
        .map((row) => [row.currency_code, row.list_price, row.regular_price])
    ).toEqual([
      ["try", null, 300],
      ["eur", 8, 9],
    ])
  })

  it("leaves out list prices of variants that are not in the product list", () => {
    const rows = buildPriceListTemplateRows({
      products: [],
      listPrices: [
        { variant_id: "variant_x", currency_code: "try", amount: 8, min_quantity: null, max_quantity: null },
      ],
      currencyCodes: ["try"],
    })

    expect(rows).toEqual([])
  })
})
