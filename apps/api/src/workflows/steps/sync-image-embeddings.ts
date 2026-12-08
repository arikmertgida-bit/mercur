import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { parseRows } from "../../lib/graph-schemas"
import { StoredEmbedding, StoredEmbeddingSchema } from "../../lib/image-embedding/plan"
import { IMAGE_EMBEDDING_MODULE } from "../../modules/image-embedding"
import ImageEmbeddingService from "../../modules/image-embedding/service"

export type ImageEmbeddingWrite = {
  image_id: string
  product_id: string
  url: string
  model_version: string
  vector: number[] | null
  skip_reason: string | null
}

const STORED_FIELDS = [
  "id",
  "image_id",
  "product_id",
  "url",
  "model_version",
  "vector",
  "skip_reason",
]

type UpsertCompensation = {
  createdIds: string[]
  previous: StoredEmbedding[]
}

const toWrite = (row: StoredEmbedding): ImageEmbeddingWrite & { id: string } => ({
  id: row.id,
  image_id: row.image_id,
  product_id: row.product_id,
  url: row.url,
  model_version: row.model_version,
  vector: row.vector,
  skip_reason: row.skip_reason,
})

// image_id is unique: an existing row is updated in place, others are created.
export const upsertImageEmbeddingsStep = createStep(
  "upsert-image-embeddings",
  async (writes: ImageEmbeddingWrite[], { container }) => {
    if (!writes.length) {
      return new StepResponse<number, UpsertCompensation>(0, { createdIds: [], previous: [] })
    }
    const service = container.resolve<ImageEmbeddingService>(IMAGE_EMBEDDING_MODULE)
    const existing = parseRows(
      StoredEmbeddingSchema,
      await service.listImageEmbeddings(
        { image_id: writes.map((write) => write.image_id) },
        { select: STORED_FIELDS }
      )
    )
    const existingByImage = new Map(existing.map((row) => [row.image_id, row]))

    const updates = writes.flatMap((write) => {
      const row = existingByImage.get(write.image_id)
      return row ? [{ ...write, id: row.id }] : []
    })
    const creates = writes.filter((write) => !existingByImage.has(write.image_id))

    if (updates.length) {
      await service.updateImageEmbeddings(updates)
    }
    const created = creates.length ? await service.createImageEmbeddings(creates) : []

    return new StepResponse<number, UpsertCompensation>(writes.length, {
      createdIds: created.map((row) => row.id),
      previous: updates.flatMap((update) => {
        const row = existingByImage.get(update.image_id)
        return row ? [row] : []
      }),
    })
  },
  async (compensation: UpsertCompensation | undefined, { container }) => {
    if (!compensation) {
      return
    }
    const service = container.resolve<ImageEmbeddingService>(IMAGE_EMBEDDING_MODULE)
    if (compensation.createdIds.length) {
      await service.deleteImageEmbeddings(compensation.createdIds)
    }
    if (compensation.previous.length) {
      await service.updateImageEmbeddings(compensation.previous.map(toWrite))
    }
  }
)

export const deleteImageEmbeddingsStep = createStep(
  "delete-image-embeddings",
  async (ids: string[], { container }) => {
    if (!ids.length) {
      return new StepResponse<number, StoredEmbedding[]>(0, [])
    }
    const service = container.resolve<ImageEmbeddingService>(IMAGE_EMBEDDING_MODULE)
    const previous = parseRows(
      StoredEmbeddingSchema,
      await service.listImageEmbeddings({ id: ids }, { select: STORED_FIELDS })
    )
    await service.deleteImageEmbeddings(ids)
    return new StepResponse<number, StoredEmbedding[]>(ids.length, previous)
  },
  async (previous: StoredEmbedding[] | undefined, { container }) => {
    if (!previous?.length) {
      return
    }
    const service = container.resolve<ImageEmbeddingService>(IMAGE_EMBEDDING_MODULE)
    await service.createImageEmbeddings(previous.map(toWrite))
  }
)
