import { mapSort, PREMIUM_SELLER_RANKING_RULE, RANKING_RULES } from "../ranking"

describe("search ranking", () => {
  it("ranks relevance, then an explicit sort, then featured stores, then newest", () => {
    expect(RANKING_RULES).toEqual([
      "words",
      "typo",
      "proximity",
      "attribute",
      "sort",
      PREMIUM_SELLER_RANKING_RULE,
      "exactness",
      "created_at:desc",
    ])
  })

  it("sends no Meilisearch sort when the shopper has not chosen one", () => {
    expect(mapSort(undefined)).toBeUndefined()
  })

  it.each([
    ["price_asc", ["default_price_amount:asc"]],
    ["price_desc", ["default_price_amount:desc"]],
    ["created_at", ["created_at:desc"]],
    ["created_at_asc", ["created_at:asc"]],
  ] as const)("maps the %s choice exactly", (sort, expected) => {
    expect(mapSort(sort)).toEqual(expected)
  })
})
