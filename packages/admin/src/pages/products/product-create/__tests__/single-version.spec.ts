import { describe, expect, it } from "vitest"

import { normalizeVariants } from "../utils"

const variant = {
  should_create: true,
  is_default: true,
  title: "",
  variant_rank: 0,
  options: {},
  prices: {},
  inventory: {},
}

describe("a product sold in a single version", () => {
  it("is sent without any option and named after the product", () => {
    const [named] = normalizeVariants([variant], "Kulaklık", { reg_tr: "try" })

    expect(named.options).toBeUndefined()
    expect(named.title).toBe("Kulaklık")
  })

  it("keeps a title the admin typed", () => {
    const [named] = normalizeVariants(
      [{ ...variant, title: "Özel ad" }],
      "Kulaklık",
      { reg_tr: "try" }
    )

    expect(named.title).toBe("Özel ad")
  })
})
