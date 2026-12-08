import { z } from 'zod'

import { EMBEDDING_DIMENSIONS, MAX_IMAGES_PER_PRODUCT } from '../visual-search/constants'

export type ProductImageRow = {
  id: string
  url: string
  rank?: number | null
}

export type StoredEmbedding = {
  id: string
  image_id: string
  product_id: string
  url: string
  model_version: string
  vector: number[] | null
  skip_reason: string | null
}

export const StoredVectorSchema = z.array(z.number().finite()).length(EMBEDDING_DIMENSIONS)

export const StoredEmbeddingSchema = z.object({
  id: z.string(),
  image_id: z.string(),
  product_id: z.string(),
  url: z.string(),
  model_version: z.string(),
  vector: StoredVectorSchema.nullable(),
  skip_reason: z.string().nullable(),
})

// Display order (rank, then id for a stable tie-break), capped.
export function selectProductImages(
  images: ReadonlyArray<ProductImageRow | null | undefined> | null | undefined
): ProductImageRow[] {
  return (images ?? [])
    .filter((image): image is ProductImageRow => Boolean(image?.id && image.url))
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0) || a.id.localeCompare(b.id))
    .slice(0, MAX_IMAGES_PER_PRODUCT)
}

export type EmbeddingPlan = {
  toEmbed: ProductImageRow[]
  staleIds: string[]
}

// An image needs (re)embedding when it has no row, its URL changed, or the
// row came from another model. Rows of images that are no longer among the
// product's selected images are stale. `modelVersion` null = the service did
// not answer, so model drift cannot be judged and only missing/changed rows
// are planned.
export function planProductEmbeddings(
  productId: string,
  images: ProductImageRow[],
  rows: StoredEmbedding[],
  modelVersion: string | null
): EmbeddingPlan {
  const productRows = rows.filter((row) => row.product_id === productId)
  const rowByImage = new Map(productRows.map((row) => [row.image_id, row]))
  const keep = new Set(images.map((image) => image.id))

  const toEmbed = images.filter((image) => {
    const row = rowByImage.get(image.id)
    if (!row || row.url !== image.url) {
      return true
    }
    return modelVersion !== null && row.model_version !== modelVersion
  })

  const staleIds = productRows.filter((row) => !keep.has(row.image_id)).map((row) => row.id)

  return { toEmbed, staleIds }
}

// `_vectors.image` for a product document: one vector per selected image that
// has one, in display order; null opts the document out (Meilisearch v1.46
// rejects the whole batch when the field is missing for a userProvided
// embedder, so it is always written).
export function buildImageVectors(
  images: ProductImageRow[],
  rowsByImageId: Map<string, StoredEmbedding>
): number[][] | null {
  const vectors = images.flatMap((image) => {
    const row = rowsByImageId.get(image.id)
    return row?.vector && row.url === image.url ? [row.vector] : []
  })
  return vectors.length ? vectors : null
}
