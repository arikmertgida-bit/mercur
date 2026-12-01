import { describe, expect, it } from "vitest"

import { normalizeProductFormValues, normalizeVariants } from "../utils"

const variant = {
  should_create: true,
  is_default: true,
  title: "",
  variant_rank: 0,
  options: {},
  prices: {},
  inventory: {},
  media: [],
}

const normalize = (attributes: Parameters<typeof normalizeProductFormValues>[0]["attributes"]) =>
  normalizeProductFormValues(
    {
      title: " Kulaklık ",
      handle: "kulaklik",
      status: "published",
      discountable: true,
      attributes,
      variants: [variant],
      category_id: "pcat_1",
      shipping_profile_id: "sp_1",
      origin_country: "tr",
    },
    ["try"]
  )

describe("a product sold in a single version", () => {
  it("is sent without any option and named after the product", () => {
    const payload = normalize([])

    expect(payload.attributes).toBeUndefined()
    expect(payload.variants).toHaveLength(1)
    expect(payload.variants[0].options).toBeUndefined()
    expect(payload.variants[0].title).toBe("Kulaklık")
  })

  it("keeps its other attributes", () => {
    const payload = normalize([
      {
        title: "Garanti",
        type: "text",
        values: "2 yıl",
        is_custom: true,
        use_for_variants: false,
      },
    ])

    expect(payload.attributes).toEqual([
      { title: "Garanti", type: "text", value: "2 yıl" },
    ])
  })

  it("names a variant after its values when it has some", () => {
    const [named] = normalizeVariants(
      [{ ...variant, is_default: false, options: { Renk: "Siyah" } }],
      "Kulaklık",
      ["try"]
    )

    expect(named.title).toBe("Siyah")
    expect(named.options).toEqual({ Renk: "Siyah" })
  })
})
