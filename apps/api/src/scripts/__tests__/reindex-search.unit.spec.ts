import { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { indexProductPage } from "../../lib/search/reindex"
import reindexSearch, { BATCH_SIZE } from "../reindex-search"

jest.mock("../../lib/search/reindex", () => ({
  indexProductPage: jest.fn(async () => undefined),
  loadDefaultSalesChannelId: jest.fn(async () => "sc_1"),
  loadRegions: jest.fn(async () => []),
}))

type ProductGraphArgs = {
  filters?: { id?: { $gt: string }; status?: string }
  pagination?: { skip?: number; take?: number; order?: Record<string, string> }
}

describe("reindex-search", () => {
  it("walks published products by id in a fixed order, so a full reindex neither skips nor repeats a product", async () => {
    const products = Array.from({ length: BATCH_SIZE + 1 }, (_, index) => ({
      id: `prod_${String(index).padStart(4, "0")}`,
    }))
    const calls: ProductGraphArgs[] = []
    const graph = jest.fn(async (args: ProductGraphArgs) => {
      calls.push(args)
      const afterId = args.filters?.id?.$gt ?? null
      return {
        data: products
          .filter((product) => afterId === null || product.id > afterId)
          .slice(args.pagination?.skip ?? 0)
          .slice(0, args.pagination?.take ?? products.length),
      }
    })
    const logger = { info: jest.fn() }
    const services: Record<string, unknown> = {
      [ContainerRegistrationKeys.LOGGER]: logger,
      [ContainerRegistrationKeys.QUERY]: { graph },
    }
    const args = { container: { resolve: (key: string) => services[key] } } as unknown as ExecArgs

    await reindexSearch(args)

    const indexed = jest.mocked(indexProductPage).mock.calls.flatMap(([, page]) => page)
    expect(indexed).toHaveLength(products.length)
    calls.forEach((call) => {
      expect(call.pagination?.skip ?? 0).toBe(0)
      expect(call.pagination?.order).toEqual({ id: "ASC" })
      expect(call.filters?.status).toBe("published")
    })
    expect(calls[1].filters?.id).toEqual({ $gt: products[BATCH_SIZE - 1].id })
  })
})
