import { describe, expect, it } from "vitest"

import { withSalesChannelFields } from "./sales-channel-product-query"

describe("withSalesChannelFields", () => {
  it("asks for the product's sales channels on top of the table fields", () => {
    const query = withSalesChannelFields({
      limit: 50,
      fields: "id,title,variants.id",
    })

    expect(query.fields.split(",")).toEqual(
      expect.arrayContaining(["id", "title", "variants.id", "*sales_channels"])
    )
    expect(query.limit).toEqual(50)
  })

  it("adds the sales channels to the default fields when the table sets none", () => {
    expect(withSalesChannelFields({ limit: 50, fields: undefined }).fields).toEqual("*sales_channels")
  })
})
