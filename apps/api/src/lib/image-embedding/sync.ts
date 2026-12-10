import type { Query } from '@medusajs/framework'
import { IFileModuleService, Logger, MedusaContainer } from '@medusajs/framework/types'
import { ContainerRegistrationKeys, Modules } from '@medusajs/framework/utils'
import { ProductStatus } from '@mercurjs/types'
import { z } from 'zod'

import { parseRows } from '../graph-schemas'
import { forEachInSequence, STEP, StepOutcome } from '@mercurjs/core/utils/sequential'
import {
  getVisualSearchClient,
  VisualSearchClient,
  VisualSearchRejectedError,
  VisualSearchUnavailableError,
} from '../visual-search/client'
import { detectImageMime } from '../visual-search/constants'
import { minioKeyFromImageUrl } from './image-source'
import {
  planProductEmbeddings,
  ProductImageRow,
  selectProductImages,
  StoredEmbeddingSchema,
} from './plan'
import { IMAGE_EMBEDDING_MODULE } from '../../modules/image-embedding'
import ImageEmbeddingService from '../../modules/image-embedding/service'
import { ImageEmbeddingWrite } from '../../workflows/steps/sync-image-embeddings'
import { syncImageEmbeddingsWorkflow } from '../../workflows/sync-image-embeddings'

export const SKIP_REASON = {
  externalUrl: 'external_url',
  unsupported: 'unsupported',
  tooLarge: 'too_large',
  invalidImage: 'invalid_image',
} as const

const ProductImagesRowSchema = z.object({
  id: z.string(),
  status: z.string(),
  images: z
    .array(
      z
        .object({
          id: z.string(),
          url: z.string(),
          rank: z.number().nullable().optional(),
        })
        .nullable()
    )
    .nullable()
    .optional(),
})

const STORED_FIELDS = ['id', 'image_id', 'product_id', 'url', 'model_version', 'vector', 'skip_reason']

export type EmbeddingSyncResult = {
  changedProductIds: string[]
  // Published products with images still to embed after this call (budget,
  // outage or an image file that could not be read).
  incompleteProductIds: string[]
  embedded: number
  skipped: number
  deleted: number
  // Images still waiting because the per-call budget ran out.
  remaining: number
  // Set when the service could not be used; vectors already computed in the
  // same call are still stored.
  unavailable: VisualSearchUnavailableError | null
}

// kayi_visual_search runs one inference at a time with a short queue. Indexing
// work from this process (subscriber + job) goes through one chain so it never
// fills that queue and leaves room for customers' searches.
let embeddingChain: Promise<void> = Promise.resolve()

function runSerially<T>(task: () => Promise<T>): Promise<T> {
  const run = embeddingChain.then(task, task)
  embeddingChain = run.then(
    () => undefined,
    () => undefined
  )
  return run
}

function requireBucket(): string {
  const bucket = process.env.MINIO_BUCKET
  if (!bucket) {
    throw new Error('[image-embedding] Missing required environment variable: MINIO_BUCKET')
  }
  return bucket
}

type EmbedOutcome =
  | { kind: 'write'; write: ImageEmbeddingWrite }
  | { kind: 'retry_later' }
  | { kind: 'unavailable'; error: VisualSearchUnavailableError }

async function embedOne(
  deps: { client: VisualSearchClient; files: IFileModuleService; logger: Logger; bucket: string },
  productId: string,
  image: ProductImageRow,
  modelVersion: string
): Promise<EmbedOutcome> {
  const skip = (reason: string): EmbedOutcome => ({
    kind: 'write',
    write: {
      image_id: image.id,
      product_id: productId,
      url: image.url,
      model_version: modelVersion,
      vector: null,
      skip_reason: reason,
    },
  })

  const key = minioKeyFromImageUrl(image.url, deps.bucket)
  if (!key) {
    return skip(SKIP_REASON.externalUrl)
  }

  let bytes: Buffer
  try {
    bytes = await deps.files.getAsBuffer(key)
  } catch (error) {
    deps.logger.warn(
      `[image-embedding] could not read image ${image.id} of product ${productId} from storage: ${
        error instanceof Error ? error.message : String(error)
      }`
    )
    return { kind: 'retry_later' }
  }

  const mime = detectImageMime(bytes)
  if (!mime) {
    return skip(SKIP_REASON.unsupported)
  }

  try {
    const embedding = await deps.client.embed(bytes, mime)
    return {
      kind: 'write',
      write: {
        image_id: image.id,
        product_id: productId,
        url: image.url,
        model_version: embedding.model_version,
        vector: embedding.vector,
        skip_reason: null,
      },
    }
  } catch (error) {
    if (error instanceof VisualSearchRejectedError) {
      return skip(error.reason)
    }
    if (error instanceof VisualSearchUnavailableError) {
      return { kind: 'unavailable', error }
    }
    throw error
  }
}

async function resolveModelVersion(
  client: VisualSearchClient
): Promise<{ modelVersion: string | null; unavailable: VisualSearchUnavailableError | null }> {
  try {
    return { modelVersion: await client.modelVersion(), unavailable: null }
  } catch (error) {
    if (error instanceof VisualSearchUnavailableError) {
      return { modelVersion: null, unavailable: error }
    }
    throw error
  }
}

export type EmbeddingSyncOptions = {
  imageBudget?: number
  // Model version the caller already asked the service for, so one job run
  // asks once instead of once per page.
  modelVersion?: string
}

// Brings image_embedding in line with the given products' current images:
// embeds new/changed images of published products (in display order, at most
// `imageBudget` model calls) and deletes rows of images that are gone,
// including every row of a product that no longer exists. Callers reindex
// `changedProductIds` so the documents pick up `_vectors.image`.
export async function syncProductImageEmbeddings(
  container: MedusaContainer,
  productIds: string[],
  options: EmbeddingSyncOptions = {}
): Promise<EmbeddingSyncResult> {
  const ids = Array.from(new Set(productIds))
  const result: EmbeddingSyncResult = {
    changedProductIds: [],
    incompleteProductIds: [],
    embedded: 0,
    skipped: 0,
    deleted: 0,
    remaining: 0,
    unavailable: null,
  }
  if (!ids.length) {
    return result
  }

  const query = container.resolve<Query>(ContainerRegistrationKeys.QUERY)
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)
  const service = container.resolve<ImageEmbeddingService>(IMAGE_EMBEDDING_MODULE)

  const { data } = await query.graph({
    entity: 'product',
    fields: ['id', 'status', 'images.id', 'images.url', 'images.rank'],
    filters: { id: ids },
  })
  const products = parseRows(ProductImagesRowSchema, data)
  const rows = parseRows(
    StoredEmbeddingSchema,
    await service.listImageEmbeddings({ product_id: ids }, { select: STORED_FIELDS })
  )

  const existingProductIds = new Set(products.map((product) => product.id))
  const deleteIds = rows.filter((row) => !existingProductIds.has(row.product_id)).map((row) => row.id)
  const changed = new Set<string>()
  rows.filter((row) => !existingProductIds.has(row.product_id)).forEach((row) => changed.add(row.product_id))

  // Rows of another model only show up against the live model version, so it
  // is asked whenever a published product is involved.
  const hasPublished = products.some((product) => product.status === ProductStatus.PUBLISHED)
  const client = getVisualSearchClient()
  const { modelVersion, unavailable } = options.modelVersion
    ? { modelVersion: options.modelVersion, unavailable: null }
    : hasPublished
      ? await resolveModelVersion(client)
      : { modelVersion: null, unavailable: null }
  result.unavailable = unavailable

  const pending: Array<{ productId: string; image: ProductImageRow }> = []
  for (const product of products) {
    const images = selectProductImages(product.images)
    const plan = planProductEmbeddings(product.id, images, rows, modelVersion)
    if (plan.staleIds.length) {
      deleteIds.push(...plan.staleIds)
      changed.add(product.id)
    }
    if (product.status === ProductStatus.PUBLISHED) {
      pending.push(...plan.toEmbed.map((image) => ({ productId: product.id, image })))
    }
  }

  const writes: ImageEmbeddingWrite[] = []
  const incomplete = new Set<string>()
  const leaveRest = (index: number): void => {
    result.remaining = pending.length - index
    pending.slice(index).forEach(({ productId }) => incomplete.add(productId))
  }
  if (modelVersion && pending.length) {
    const deps = {
      client,
      files: container.resolve<IFileModuleService>(Modules.FILE),
      logger,
      bucket: requireBucket(),
    }
    const budget = options.imageBudget ?? Number.POSITIVE_INFINITY
    await runSerially(() =>
      forEachInSequence(pending, async ({ productId, image }, index): Promise<StepOutcome> => {
        if (index >= budget) {
          leaveRest(index)
          return STEP.stop
        }
        const outcome = await embedOne(deps, productId, image, modelVersion)
        if (outcome.kind === 'unavailable') {
          result.unavailable = outcome.error
          leaveRest(index)
          return STEP.stop
        }
        if (outcome.kind === 'retry_later') {
          incomplete.add(productId)
        }
        if (outcome.kind === 'write') {
          writes.push(outcome.write)
          changed.add(productId)
          if (outcome.write.vector) {
            result.embedded += 1
          } else {
            result.skipped += 1
          }
        }
        return STEP.continue
      })
    )
  } else {
    leaveRest(0)
  }

  if (writes.length || deleteIds.length) {
    await syncImageEmbeddingsWorkflow(container).run({
      input: { writes, delete_ids: deleteIds },
    })
  }

  result.deleted = deleteIds.length
  result.changedProductIds = [...changed]
  result.incompleteProductIds = [...incomplete]
  return result
}

// Drops every stored vector of the given (deleted) products.
export async function removeProductImageEmbeddings(
  container: MedusaContainer,
  productIds: string[]
): Promise<number> {
  const ids = Array.from(new Set(productIds))
  if (!ids.length) {
    return 0
  }
  const service = container.resolve<ImageEmbeddingService>(IMAGE_EMBEDDING_MODULE)
  const rows = parseRows(
    z.object({ id: z.string() }),
    await service.listImageEmbeddings({ product_id: ids }, { select: ['id'] })
  )
  if (!rows.length) {
    return 0
  }
  await syncImageEmbeddingsWorkflow(container).run({
    input: { writes: [], delete_ids: rows.map((row) => row.id) },
  })
  return rows.length
}
