import { sortProductOptions } from "../../api/utils/product-option-order"
import {
  withNextVariantRanks,
  withUniqueVariantRanks,
} from "../../workflows/product/utils/next-variant-ranks"
import { compareOptionValueNames, compareRankedNames } from "../option-value-order"

const sorted = (names: string[]): string[] =>
  [...names].sort(compareOptionValueNames)

describe("compareOptionValueNames", () => {
  it("sorts numbers by value", () => {
    expect(sorted(["40", "9", "36.5", "36,25", "100", "36"])).toEqual([
      "9", "36", "36,25", "36.5", "40", "100",
    ])
  })

  it("sorts clothing sizes by the size scale", () => {
    expect(
      sorted(["XL", "S", "XXXL", "2XL", "M", "xs", "L", "6XL", "XXS", "4XL"])
    ).toEqual(["XXS", "xs", "S", "M", "L", "XL", "2XL", "XXXL", "4XL", "6XL"])
  })

  it("puts other names last and keeps their order", () => {
    expect(sorted(["Standart", "M", "Antrasit", "40", "S"])).toEqual([
      "40", "S", "M", "Standart", "Antrasit",
    ])
  })
})

describe("compareRankedNames", () => {
  it("follows the rank and falls back for values without one", () => {
    const values = [
      { id: "4", name: "S", rank: null },
      { id: "3", name: "Mavi", rank: null },
      { id: "2", name: "Gri", rank: 1 },
      { id: "5", name: "Lila", rank: null },
      { id: "1", name: "XL", rank: 0 },
    ]
    expect(values.sort(compareRankedNames).map((v) => v.name)).toEqual([
      "XL", "Gri", "S", "Mavi", "Lila",
    ])
  })
})

describe("sortProductOptions", () => {
  it("sorts values, variants and options", () => {
    const product = {
      options: [
        { id: "renk", values: [{ id: "1", value: "Mavi", rank: 1 }, { id: "2", value: "Gri", rank: 0 }] },
        { id: "beden", values: [{ id: "3", value: "M" }, { id: "4", value: "S" }] },
      ],
      variants: [
        { id: "b", variant_rank: 1, options: [{ option_id: "renk" }, { option_id: "beden" }] },
        { id: "a", variant_rank: 0, options: [] },
      ],
    }
    sortProductOptions([product], () => new Map([["beden", 0], ["renk", 1]]))
    expect(product.options.map((o) => o.id)).toEqual(["beden", "renk"])
    expect(product.options.map((o) => o.values.map((v) => v.value))).toEqual([
      ["S", "M"],
      ["Gri", "Mavi"],
    ])
    expect(product.variants.map((v) => v.id)).toEqual(["a", "b"])
    expect(product.variants[1].options.map((o) => o.option_id)).toEqual(["beden", "renk"])
  })

  it("leaves variants read without a rank alone", () => {
    const product = { variants: [{ id: "b" }, { id: "a" }] }
    sortProductOptions([product])
    expect(product.variants.map((v) => v.id)).toEqual(["b", "a"])
  })
})

describe("variant ranks", () => {
  it("makes ranks unique in the order they ask for", () => {
    expect(
      withUniqueVariantRanks([
        { id: "c", variant_rank: 2 },
        { id: "d", variant_rank: 2 },
        { id: "a", variant_rank: 0 },
      ])
    ).toEqual([
      { id: "a", variant_rank: 0 },
      { id: "c", variant_rank: 1 },
      { id: "d", variant_rank: 2 },
    ])
  })

  it("continues after the product's last variant", () => {
    const added: { product_id: string; variant_rank?: number }[] = [
      { product_id: "p1" },
      { product_id: "p1", variant_rank: 9 },
      { product_id: "p1" },
      { product_id: "p2" },
    ]
    expect(
      withNextVariantRanks(added, [
        { product_id: "p1", variant_rank: 3 },
        { product_id: "p1", variant_rank: 1 },
      ]).map((v) => v.variant_rank)
    ).toEqual([4, 9, 10, 0])
  })
})
