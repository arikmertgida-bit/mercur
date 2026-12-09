import { asValue } from "@medusajs/framework/awilix"
import { ContainerRegistrationKeys, createMedusaContainer, Modules } from "@medusajs/framework/utils"

import { IMAGE_EMBEDDING_MODULE } from "../../../modules/image-embedding"
import { SyncImageEmbeddingsWorkflowInput } from "../../../workflows/sync-image-embeddings"
import { ImageMime } from "../../visual-search/constants"
import { VisualSearchRejectedError, VisualSearchUnavailableError } from "../../visual-search/client"
import { StoredEmbedding } from "../plan"
import { SKIP_REASON, syncProductImageEmbeddings } from "../sync"

const workflowRuns: SyncImageEmbeddingsWorkflowInput[] = []
jest.mock("../../../workflows/sync-image-embeddings", () => ({
  syncImageEmbeddingsWorkflow: () => ({
    run: async ({ input }: { input: SyncImageEmbeddingsWorkflowInput }) => {
      workflowRuns.push(input)
      return { result: { written: input.writes.length, deleted: input.delete_ids.length } }
    },
  }),
}))

const embed = jest.fn<Promise<{ model_version: string; dimensions: 768; vector: number[] }>, [Buffer, ImageMime]>()
const modelVersion = jest.fn<Promise<string>, []>()
jest.mock("../../visual-search/client", () => {
  const actual = jest.requireActual<typeof import("../../visual-search/client")>("../../visual-search/client")
  return { ...actual, getVisualSearchClient: () => ({ embed, modelVersion }) }
})

const MODEL = "siglip2@dedd1e35"
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
const GIF = Buffer.from("GIF89a....")
const vec = (seed: number): number[] => Array.from({ length: 768 }, () => seed)
const url = (key: string): string => `http://localhost:9002/kayi-media/${key}`

type ProductFixture = {
  id: string
  status: string
  images: Array<{ id: string; url: string; rank: number }>
}

const setup = (products: ProductFixture[], rows: StoredEmbedding[], files: Record<string, Buffer>) => {
  const container = createMedusaContainer()
  container.register(
    ContainerRegistrationKeys.QUERY,
    asValue({
      graph: async ({ filters }: { filters: { id: string[] } }) => ({
        data: products.filter((product) => filters.id.includes(product.id)),
      }),
    })
  )
  container.register(
    ContainerRegistrationKeys.LOGGER,
    asValue({ warn: jest.fn(), error: jest.fn(), info: jest.fn() })
  )
  container.register(
    IMAGE_EMBEDDING_MODULE,
    asValue({
      listImageEmbeddings: async ({ product_id }: { product_id: string[] }) =>
        rows.filter((row) => product_id.includes(row.product_id)),
    })
  )
  const getAsBuffer = jest.fn(async (key: string): Promise<Buffer> => {
    const bytes = files[key]
    if (!bytes) {
      throw new Error(`NoSuchKey ${key}`)
    }
    return bytes
  })
  container.register(Modules.FILE, asValue({ getAsBuffer }))
  return { container, getAsBuffer }
}

beforeEach(() => {
  workflowRuns.length = 0
  embed.mockReset()
  modelVersion.mockReset()
  modelVersion.mockResolvedValue(MODEL)
  embed.mockImplementation(async () => ({ model_version: MODEL, dimensions: 768, vector: vec(1) }))
  process.env.MINIO_BUCKET = "kayi-media"
})

describe("syncProductImageEmbeddings", () => {
  it("embeds a published product's new images in display order and stores them in one workflow run", async () => {
    const { container, getAsBuffer } = setup(
      [
        {
          id: "prod_1",
          status: "published",
          images: [
            { id: "img_b", url: url("b.jpg"), rank: 1 },
            { id: "img_a", url: url("a.jpg"), rank: 0 },
          ],
        },
      ],
      [],
      { "a.jpg": JPEG, "b.jpg": JPEG }
    )

    const result = await syncProductImageEmbeddings(container, ["prod_1"])

    expect(getAsBuffer.mock.calls.map(([key]) => key)).toEqual(["a.jpg", "b.jpg"])
    expect(embed).toHaveBeenCalledTimes(2)
    expect(embed.mock.calls[0]?.[1]).toBe("image/jpeg")
    expect(result).toMatchObject({ embedded: 2, skipped: 0, changedProductIds: ["prod_1"], unavailable: null })
    expect(workflowRuns).toHaveLength(1)
    expect(workflowRuns[0]?.writes.map((write) => [write.image_id, write.model_version])).toEqual([
      ["img_a", MODEL],
      ["img_b", MODEL],
    ])
  })

  it("records refused images once instead of retrying them forever", async () => {
    embed.mockRejectedValueOnce(new VisualSearchRejectedError("too_large", "too_many_pixels"))
    const { container } = setup(
      [
        {
          id: "prod_1",
          status: "published",
          images: [
            { id: "img_big", url: url("big.jpg"), rank: 0 },
            { id: "img_gif", url: url("x.gif"), rank: 1 },
            { id: "img_ext", url: "https://cdn.example.com/x.jpg", rank: 2 },
          ],
        },
      ],
      [],
      { "big.jpg": JPEG, "x.gif": GIF }
    )

    const result = await syncProductImageEmbeddings(container, ["prod_1"])

    expect(embed).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({ embedded: 0, skipped: 3 })
    expect(workflowRuns[0]?.writes.map((write) => [write.image_id, write.vector, write.skip_reason])).toEqual([
      ["img_big", null, "too_large"],
      ["img_gif", null, SKIP_REASON.unsupported],
      ["img_ext", null, SKIP_REASON.externalUrl],
    ])
  })

  it("keeps what it computed and reports the outage when the service goes down mid-way", async () => {
    embed
      .mockResolvedValueOnce({ model_version: MODEL, dimensions: 768, vector: vec(1) })
      .mockRejectedValueOnce(new VisualSearchUnavailableError("busy"))
    const { container } = setup(
      [
        {
          id: "prod_1",
          status: "published",
          images: [0, 1, 2].map((rank) => ({ id: `img_${rank}`, url: url(`${rank}.jpg`), rank })),
        },
      ],
      [],
      { "0.jpg": JPEG, "1.jpg": JPEG, "2.jpg": JPEG }
    )

    const result = await syncProductImageEmbeddings(container, ["prod_1"])

    expect(embed).toHaveBeenCalledTimes(2)
    expect(result.unavailable).toBeInstanceOf(VisualSearchUnavailableError)
    expect(result).toMatchObject({ embedded: 1, remaining: 2 })
    expect(workflowRuns[0]?.writes.map((write) => write.image_id)).toEqual(["img_0"])
  })

  it("still drops rows of removed images and deleted products while the service is down", async () => {
    modelVersion.mockRejectedValue(new VisualSearchUnavailableError("unreachable"))
    const kept = { id: "img_kept", url: url("kept.jpg"), rank: 0 }
    const row = (id: string, productId: string, imageId: string): StoredEmbedding => ({
      id,
      image_id: imageId,
      product_id: productId,
      url: url(`${imageId}.jpg`),
      model_version: MODEL,
      vector: vec(1),
      skip_reason: null,
    })
    const { container } = setup(
      [{ id: "prod_1", status: "published", images: [kept] }],
      [
        { ...row("row_kept", "prod_1", "img_kept"), url: kept.url },
        row("row_removed", "prod_1", "img_removed"),
        row("row_deleted_product", "prod_gone", "img_x"),
      ],
      {}
    )

    const result = await syncProductImageEmbeddings(container, ["prod_1", "prod_gone"])

    expect(embed).not.toHaveBeenCalled()
    expect(result.unavailable).toBeInstanceOf(VisualSearchUnavailableError)
    expect(workflowRuns[0]?.delete_ids.sort()).toEqual(["row_deleted_product", "row_removed"])
    expect(result.changedProductIds.sort()).toEqual(["prod_1", "prod_gone"])
  })

  it("does not embed products that are not published and honours the call budget", async () => {
    const { container } = setup(
      [
        { id: "prod_draft", status: "proposed", images: [{ id: "img_d", url: url("d.jpg"), rank: 0 }] },
        {
          id: "prod_1",
          status: "published",
          images: [0, 1, 2].map((rank) => ({ id: `img_${rank}`, url: url(`${rank}.jpg`), rank })),
        },
      ],
      [],
      { "d.jpg": JPEG, "0.jpg": JPEG, "1.jpg": JPEG, "2.jpg": JPEG }
    )

    const result = await syncProductImageEmbeddings(container, ["prod_draft", "prod_1"], { imageBudget: 2 })

    expect(embed).toHaveBeenCalledTimes(2)
    expect(result).toMatchObject({ embedded: 2, remaining: 1 })
    expect(workflowRuns[0]?.writes.map((write) => write.product_id)).toEqual(["prod_1", "prod_1"])
  })

  it("leaves an unreadable stored image for a later run without writing anything for it", async () => {
    const { container } = setup(
      [{ id: "prod_1", status: "published", images: [{ id: "img_lost", url: url("lost.jpg"), rank: 0 }] }],
      [],
      {}
    )

    const result = await syncProductImageEmbeddings(container, ["prod_1"])

    expect(embed).not.toHaveBeenCalled()
    expect(result).toMatchObject({ embedded: 0, skipped: 0 })
    expect(workflowRuns).toHaveLength(0)
  })

  it("uses the model version it is given instead of asking the service again", async () => {
    const { container } = setup(
      [{ id: "prod_1", status: "published", images: [{ id: "img_a", url: url("a.jpg"), rank: 0 }] }],
      [],
      { "a.jpg": JPEG }
    )

    const result = await syncProductImageEmbeddings(container, ["prod_1"], { modelVersion: MODEL })

    expect(modelVersion).not.toHaveBeenCalled()
    expect(result).toMatchObject({ embedded: 1, incompleteProductIds: [] })
  })

  it("names the products whose images were left for later (budget, outage or unreadable file)", async () => {
    const { container } = setup(
      [
        { id: "prod_lost", status: "published", images: [{ id: "img_lost", url: url("lost.jpg"), rank: 0 }] },
        { id: "prod_done", status: "published", images: [{ id: "img_ok", url: url("ok.jpg"), rank: 0 }] },
        { id: "prod_later", status: "published", images: [{ id: "img_later", url: url("later.jpg"), rank: 0 }] },
        { id: "prod_draft", status: "draft", images: [{ id: "img_d", url: url("d.jpg"), rank: 0 }] },
      ],
      [],
      { "ok.jpg": JPEG, "later.jpg": JPEG, "d.jpg": JPEG }
    )

    const result = await syncProductImageEmbeddings(
      container,
      ["prod_lost", "prod_done", "prod_later", "prod_draft"],
      { imageBudget: 2 }
    )

    expect(result.embedded).toBe(1)
    expect([...result.incompleteProductIds].sort()).toEqual(["prod_later", "prod_lost"])
  })

  it("names every product with images to embed as unfinished while the service is down", async () => {
    modelVersion.mockRejectedValue(new VisualSearchUnavailableError("unreachable"))
    const { container } = setup(
      [{ id: "prod_1", status: "published", images: [{ id: "img_a", url: url("a.jpg"), rank: 0 }] }],
      [],
      { "a.jpg": JPEG }
    )

    const result = await syncProductImageEmbeddings(container, ["prod_1"])

    expect(result.incompleteProductIds).toEqual(["prod_1"])
  })
})
