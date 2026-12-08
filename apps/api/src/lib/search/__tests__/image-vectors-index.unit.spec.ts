import { asValue } from "@medusajs/framework/awilix"
import { createMedusaContainer } from "@medusajs/framework/utils"

import { IMAGE_EMBEDDING_MODULE } from "../../../modules/image-embedding"
import { SearchProductRow } from "../build-docs"
import { assertTaskSucceeded, enrichSearchDoc, PRODUCT_INDEX_EMBEDDERS } from "../meilisearch-client"
import { indexProductPage } from "../reindex"
import { IndexableSearchDoc } from "../types"

const indexDocsMock = jest.fn<Promise<void>, [IndexableSearchDoc[]]>(async () => undefined)

jest.mock("../meilisearch-client", () => {
  const actual = jest.requireActual<typeof import("../meilisearch-client")>("../meilisearch-client")
  return { ...actual, indexDocs: (docs: IndexableSearchDoc[]) => indexDocsMock(docs) }
})

jest.mock("../promotion-index", () => {
  const actual = jest.requireActual<typeof import("../promotion-index")>("../promotion-index")
  return {
    ...actual,
    loadActiveProductPromotions: async () => [],
    loadUpcomingProductPromotions: async () => [],
  }
})

const vec = (seed: number): number[] => Array.from({ length: 768 }, () => seed)

const baseDoc = (overrides: Partial<IndexableSearchDoc> = {}): IndexableSearchDoc => ({
  id: "prod_1",
  type: "product",
  title: "Kırmızı kazak",
  in_stock: true,
  image_vectors: null,
  ...overrides,
})

describe("Meilisearch task outcome", () => {
  it("treats a failed or canceled task as an error instead of success", () => {
    expect(() => assertTaskSucceeded({ uid: 1, status: "succeeded", error: null }, "index")).not.toThrow()
    expect(() =>
      assertTaskSucceeded(
        {
          uid: 2,
          status: "failed",
          error: {
            code: "invalid_vector_dimensions",
            message: "wrong size",
            type: "invalid_request",
            link: "https://docs.meilisearch.com/errors#invalid_vector_dimensions",
          },
        },
        "index 1 product document(s)"
      )
    ).toThrow("invalid_vector_dimensions: wrong size")
    expect(() => assertTaskSucceeded({ uid: 3, status: "canceled", error: null }, "index")).toThrow("canceled")
  })
})

describe("product index image vectors", () => {
  it("declares the image embedder as userProvided with 768 dimensions", () => {
    expect(PRODUCT_INDEX_EMBEDDERS).toEqual({ image: { source: "userProvided", dimensions: 768 } })
  })

  it("always writes _vectors.image: the vectors, or null when there are none", () => {
    const withVectors = enrichSearchDoc(baseDoc({ image_vectors: [vec(1), vec(2)] }))
    expect(withVectors._vectors).toEqual({ image: [vec(1), vec(2)] })
    expect(withVectors).not.toHaveProperty("image_vectors")

    const without = enrichSearchDoc(baseDoc())
    expect(without._vectors).toEqual({ image: null })
  })

  it("keeps the stored vectors when a stock change reindexes the product", async () => {
    indexDocsMock.mockClear()
    const listImageEmbeddings = jest.fn(async () => [
      {
        id: "row_b",
        image_id: "img_b",
        product_id: "prod_1",
        url: "http://localhost:9002/kayi-media/b.jpg",
        model_version: "m",
        vector: vec(2),
        skip_reason: null,
      },
      {
        id: "row_a",
        image_id: "img_a",
        product_id: "prod_1",
        url: "http://localhost:9002/kayi-media/a.jpg",
        model_version: "m",
        vector: vec(1),
        skip_reason: null,
      },
    ])
    const container = createMedusaContainer()
    container.register(IMAGE_EMBEDDING_MODULE, asValue({ listImageEmbeddings }))

    const product: SearchProductRow = {
      id: "prod_1",
      title: "Kırmızı kazak",
      variants: [{ id: "var_1", manage_inventory: false }],
      images: [
        { id: "img_b", url: "http://localhost:9002/kayi-media/b.jpg", rank: 1 },
        { id: "img_a", url: "http://localhost:9002/kayi-media/a.jpg", rank: 0 },
      ],
    }

    await indexProductPage(container, [product], [], null)

    expect(listImageEmbeddings).toHaveBeenCalledTimes(1)
    expect(indexDocsMock).toHaveBeenCalledTimes(1)
    const [docs] = indexDocsMock.mock.calls[0] ?? [[]]
    expect(docs[0]?.image_vectors).toEqual([vec(1), vec(2)])
    expect(enrichSearchDoc(docs[0] ?? baseDoc())._vectors.image).toEqual([vec(1), vec(2)])
  })
})
