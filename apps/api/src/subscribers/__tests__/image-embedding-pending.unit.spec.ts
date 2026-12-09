import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { markProductsPending } from "../../lib/image-embedding/pending"
import {
  EmbeddingSyncResult,
  removeProductImageEmbeddings,
  syncProductImageEmbeddings,
} from "../../lib/image-embedding/sync"
import { removeProducts, reindexProductsById } from "../../lib/search/sync"
import { VisualSearchUnavailableError } from "../../lib/visual-search/client"
import { PENDING_REASON } from "../../modules/image-embedding/constants"
import searchSyncProductChangedHandler from "../search-sync-product-changed"
import searchSyncProductDeletedHandler from "../search-sync-product-deleted"

jest.mock("../../lib/image-embedding/pending", () => ({ markProductsPending: jest.fn() }))
jest.mock("../../lib/image-embedding/sync", () => ({
  syncProductImageEmbeddings: jest.fn(),
  removeProductImageEmbeddings: jest.fn(),
}))
jest.mock("../../lib/search/sync", () => ({
  reindexProductsById: jest.fn(),
  removeProducts: jest.fn(),
}))

const result = (overrides: Partial<EmbeddingSyncResult> = {}): EmbeddingSyncResult => ({
  changedProductIds: [],
  incompleteProductIds: [],
  embedded: 0,
  skipped: 0,
  deleted: 0,
  remaining: 0,
  unavailable: null,
  ...overrides,
})

const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
const container = {
  resolve: (key: string) => (key === ContainerRegistrationKeys.LOGGER ? logger : undefined),
} as unknown as MedusaContainer

type Args = Parameters<typeof searchSyncProductChangedHandler>[0]
const args = (id: string): Args => ({ event: { name: "product.updated", data: { id } }, container }) as unknown as Args

beforeEach(() => {
  jest.mocked(markProductsPending).mockReset()
  jest.mocked(syncProductImageEmbeddings).mockReset()
  jest.mocked(removeProductImageEmbeddings).mockReset()
  jest.mocked(reindexProductsById).mockReset()
  jest.mocked(removeProducts).mockReset()
  logger.error.mockReset()
})

describe("product subscribers queue what the image-embedding-sync job must finish", () => {
  it("queues a changed product when the visual search service is down, and still indexes it", async () => {
    const outage = new VisualSearchUnavailableError("unreachable")
    jest.mocked(syncProductImageEmbeddings).mockResolvedValue(
      result({ unavailable: outage, incompleteProductIds: ["prod_1"] })
    )

    await expect(searchSyncProductChangedHandler(args("prod_1"))).rejects.toBe(outage)

    expect(markProductsPending).toHaveBeenCalledWith(container, ["prod_1"], PENDING_REASON.embedFailed)
    expect(reindexProductsById).toHaveBeenCalledWith(container, ["prod_1"])
  })

  it("queues a changed product whose image file could not be read", async () => {
    jest.mocked(syncProductImageEmbeddings).mockResolvedValue(result({ incompleteProductIds: ["prod_1"] }))

    await searchSyncProductChangedHandler(args("prod_1"))

    expect(markProductsPending).toHaveBeenCalledWith(container, ["prod_1"], PENDING_REASON.embedFailed)
  })

  it("queues a changed product when embedding throws", async () => {
    jest.mocked(syncProductImageEmbeddings).mockRejectedValue(new Error("db down"))

    await expect(searchSyncProductChangedHandler(args("prod_1"))).rejects.toThrow("db down")

    expect(markProductsPending).toHaveBeenCalledWith(container, ["prod_1"], PENDING_REASON.embedFailed)
  })

  it("queues nothing when every image was handled", async () => {
    jest.mocked(syncProductImageEmbeddings).mockResolvedValue(result({ embedded: 1 }))

    await searchSyncProductChangedHandler(args("prod_1"))

    expect(markProductsPending).not.toHaveBeenCalled()
  })

  it("queues a deleted product whose vectors could not be removed", async () => {
    jest.mocked(removeProductImageEmbeddings).mockRejectedValue(new Error("db down"))

    await expect(searchSyncProductDeletedHandler(args("prod_1"))).rejects.toThrow("db down")

    expect(markProductsPending).toHaveBeenCalledWith(container, ["prod_1"], PENDING_REASON.removeFailed)
  })

  it("logs a failed queue write instead of losing the original error", async () => {
    const outage = new VisualSearchUnavailableError("unreachable")
    jest.mocked(syncProductImageEmbeddings).mockResolvedValue(result({ unavailable: outage }))
    jest.mocked(markProductsPending).mockRejectedValue(new Error("queue write failed"))

    await expect(searchSyncProductChangedHandler(args("prod_1"))).rejects.toBe(outage)

    expect(logger.error.mock.calls.map(([line]) => String(line)).join("\n")).toContain("prod_1")
  })
})
