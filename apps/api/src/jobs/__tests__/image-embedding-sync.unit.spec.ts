import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { syncProductImageEmbeddings } from "../../lib/image-embedding/sync"
import { IMAGE_EMBEDDING_MODULE } from "../../modules/image-embedding"
import imageEmbeddingSyncJob, { PRODUCT_PAGE } from "../image-embedding-sync"

jest.mock("../../lib/image-embedding/sync", () => ({
  syncProductImageEmbeddings: jest.fn(),
}))
jest.mock("../../lib/search/sync", () => ({
  reindexProductsById: jest.fn(),
}))

type ProductGraphArgs = {
  entity: string
  filters?: { id?: { $gt: string }; status?: string }
  pagination?: { skip?: number; take?: number; order?: Record<string, string> }
}

type EmbeddingListFilters = { id?: { $gt: string } }
type EmbeddingListConfig = { skip?: number; take?: number; order?: Record<string, string> }

const productIds = Array.from(
  { length: PRODUCT_PAGE + 1 },
  (_, index) => `prod_${String(index).padStart(4, "0")}`
)
const embeddingRows = [
  { id: "imgemb_1", product_id: "prod_0000" },
  { id: "imgemb_2", product_id: "prod_deleted" },
]

const buildContainer = () => {
  const productCalls: ProductGraphArgs[] = []
  const embeddingCalls: { filters: EmbeddingListFilters; config: EmbeddingListConfig }[] = []
  const graph = jest.fn(async (args: ProductGraphArgs) => {
    productCalls.push(args)
    const afterId = args.filters?.id?.$gt ?? null
    const take = args.pagination?.take ?? productIds.length
    return {
      data: productIds
        .filter((id) => afterId === null || id > afterId)
        .slice(args.pagination?.skip ?? 0)
        .slice(0, take)
        .map((id) => ({ id })),
    }
  })
  const listImageEmbeddings = jest.fn(
    async (filters: EmbeddingListFilters, config: EmbeddingListConfig) => {
      embeddingCalls.push({ filters, config })
      const afterId = filters.id?.$gt ?? null
      return embeddingRows
        .filter((row) => afterId === null || row.id > afterId)
        .slice(config.skip ?? 0)
        .slice(0, config.take ?? embeddingRows.length)
    }
  )
  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
  const services: Record<string, unknown> = {
    [ContainerRegistrationKeys.LOGGER]: logger,
    [ContainerRegistrationKeys.QUERY]: { graph },
    [IMAGE_EMBEDDING_MODULE]: { listImageEmbeddings },
  }
  const container = { resolve: (key: string) => services[key] } as unknown as MedusaContainer
  return { container, productCalls, embeddingCalls }
}

describe("image-embedding-sync catalogue walk", () => {
  beforeEach(() => {
    jest.mocked(syncProductImageEmbeddings).mockReset()
    jest.mocked(syncProductImageEmbeddings).mockResolvedValue({
      changedProductIds: [],
      embedded: 0,
      skipped: 0,
      deleted: 0,
      remaining: 0,
      unavailable: null,
    })
  })

  it("pages published products by id (after the last id, ordered by id), never by an offset", async () => {
    const { container, productCalls } = buildContainer()

    await imageEmbeddingSyncJob(container)

    expect(productCalls).toHaveLength(2)
    productCalls.forEach((call) => {
      expect(call.pagination?.skip ?? 0).toBe(0)
      expect(call.pagination?.order).toEqual({ id: "ASC" })
      expect(call.filters?.status).toBe("published")
    })
    expect(productCalls[0].filters?.id).toBeUndefined()
    expect(productCalls[1].filters?.id).toEqual({ $gt: productIds[PRODUCT_PAGE - 1] })
  })

  it("pages stored vectors by id as well and still sweeps only products that were not walked", async () => {
    const { container, embeddingCalls } = buildContainer()

    await imageEmbeddingSyncJob(container)

    expect(embeddingCalls.length).toBeGreaterThan(0)
    embeddingCalls.forEach((call) => {
      expect(call.config.skip ?? 0).toBe(0)
      expect(call.config.order).toEqual({ id: "ASC" })
    })
    expect(jest.mocked(syncProductImageEmbeddings)).toHaveBeenLastCalledWith(
      container,
      ["prod_deleted"],
      { imageBudget: 0 }
    )
  })
})
