import { describe, expect, it } from "vitest"

import { keepReachableNavItems } from "./reachable-nav"

const ITEMS = [
  {
    to: "/products",
    label: "Products",
    icon: "tag",
    items: [
      { to: "/collections", label: "Collections" },
      { to: "/categories", label: "Categories" },
    ],
  },
  { to: "/stores", label: "Stores" },
]

const only =
  (...paths: string[]) =>
  ({ to }: { to: string }): boolean =>
    paths.includes(to)

describe("keepReachableNavItems", () => {
  it("drops the children that cannot be opened", () => {
    expect(keepReachableNavItems(ITEMS, only("/products", "/categories"))).toEqual([
      { ...ITEMS[0], items: [{ to: "/categories", label: "Categories" }] },
    ])
  })

  it("lifts the children of a parent that cannot be opened", () => {
    expect(keepReachableNavItems(ITEMS, only("/collections", "/stores"))).toEqual([
      { to: "/collections", label: "Collections", icon: "tag" },
      { to: "/stores", label: "Stores", items: undefined },
    ])
  })
})
