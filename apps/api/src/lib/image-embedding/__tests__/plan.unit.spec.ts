import { minioKeyFromImageUrl } from "../image-source"
import {
  buildImageVectors,
  planProductEmbeddings,
  ProductImageRow,
  selectProductImages,
  StoredEmbedding,
} from "../plan"

const MODEL = "siglip2@dedd1e35"
const vec = (seed: number): number[] => Array.from({ length: 768 }, () => seed)

const image = (id: string, rank: number): ProductImageRow => ({
  id,
  url: `http://localhost:9002/kayi-media/${id}.jpg`,
  rank,
})

const row = (img: ProductImageRow, overrides: Partial<StoredEmbedding> = {}): StoredEmbedding => ({
  id: `row_${img.id}`,
  image_id: img.id,
  product_id: "prod_1",
  url: img.url,
  model_version: MODEL,
  vector: vec(1),
  skip_reason: null,
  ...overrides,
})

describe("selectProductImages", () => {
  it("keeps display order and at most 10 images", () => {
    const images = Array.from({ length: 12 }, (_, i) => image(`img_${String(i).padStart(2, "0")}`, 11 - i))
    const selected = selectProductImages([null, ...images])
    expect(selected).toHaveLength(10)
    expect(selected[0]?.id).toBe("img_11")
    expect(selected.map((img) => img.rank)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
  })
})

describe("planProductEmbeddings", () => {
  const a = image("img_a", 0)
  const b = image("img_b", 1)

  it("embeds images without a row and leaves current rows alone", () => {
    const plan = planProductEmbeddings("prod_1", [a, b], [row(a)], MODEL)
    expect(plan.toEmbed.map((img) => img.id)).toEqual(["img_b"])
    expect(plan.staleIds).toEqual([])
  })

  it("re-embeds when the URL changed or the row came from another model", () => {
    const plan = planProductEmbeddings(
      "prod_1",
      [a, b],
      [row(a, { url: "http://localhost:9002/kayi-media/old.jpg" }), row(b, { model_version: "old-model" })],
      MODEL
    )
    expect(plan.toEmbed.map((img) => img.id)).toEqual(["img_a", "img_b"])
  })

  it("cannot judge model drift while the service is down", () => {
    const plan = planProductEmbeddings("prod_1", [b], [row(b, { model_version: "old-model" })], null)
    expect(plan.toEmbed).toEqual([])
  })

  it("marks rows of removed images as stale", () => {
    const gone = image("img_gone", 2)
    const plan = planProductEmbeddings("prod_1", [a], [row(a), row(gone)], MODEL)
    expect(plan.staleIds).toEqual(["row_img_gone"])
  })

  it("does not count a skipped image as missing", () => {
    const plan = planProductEmbeddings("prod_1", [a], [row(a, { vector: null, skip_reason: "unsupported" })], MODEL)
    expect(plan.toEmbed).toEqual([])
  })
})

describe("buildImageVectors", () => {
  const a = image("img_a", 0)
  const b = image("img_b", 1)
  const c = image("img_c", 2)

  it("lists one vector per image that has one, in display order", () => {
    const rows = new Map([
      [c.id, row(c, { vector: vec(3) })],
      [a.id, row(a, { vector: vec(1) })],
      [b.id, row(b, { vector: null, skip_reason: "unsupported" })],
    ])
    expect(buildImageVectors([a, b, c], rows)).toEqual([vec(1), vec(3)])
  })

  it("is null (not missing) when nothing is embedded, and ignores a row of an older URL", () => {
    expect(buildImageVectors([a], new Map())).toBeNull()
    expect(buildImageVectors([a], new Map([[a.id, row(a, { url: "http://x/kayi-media/old.jpg" })]]))).toBeNull()
  })
})

describe("minioKeyFromImageUrl", () => {
  it("takes the object key from any host that serves our bucket", () => {
    expect(minioKeyFromImageUrl("http://localhost:9002/kayi-media/a-01J.jpg", "kayi-media")).toBe("a-01J.jpg")
    expect(minioKeyFromImageUrl("https://kayi.com/kayi-media/seller%2F1/%C3%BCr%C3%BCn.webp", "kayi-media")).toBe(
      "seller/1/ürün.webp"
    )
  })

  it("refuses URLs outside the bucket, traversal and garbage", () => {
    expect(minioKeyFromImageUrl("https://cdn.example.com/a.jpg", "kayi-media")).toBeNull()
    expect(minioKeyFromImageUrl("http://localhost:9002/kayi-media/", "kayi-media")).toBeNull()
    expect(minioKeyFromImageUrl("http://localhost:9002/kayi-media/a//b.jpg", "kayi-media")).toBeNull()
    expect(minioKeyFromImageUrl("http://localhost:9002/kayi-media/a/%2E%2E/b.jpg", "kayi-media")).toBe("b.jpg")
    expect(minioKeyFromImageUrl("http://localhost:9002/kayi-media/%E0%A4%A.jpg", "kayi-media")).toBeNull()
    expect(minioKeyFromImageUrl("not a url", "kayi-media")).toBeNull()
  })
})
