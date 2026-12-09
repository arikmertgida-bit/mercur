import type { Query } from '@medusajs/framework'
import { MedusaContainer } from '@medusajs/framework/types'
import { ContainerRegistrationKeys } from '@medusajs/framework/utils'
import { ProductStatus } from '@mercurjs/types'
import { z } from 'zod'

import { parseRows } from '../lib/graph-schemas'
import { forEachInSequence, STEP, StepOutcome, walkKeysetPages } from '../lib/sequential'
import { syncProductImageEmbeddings } from '../lib/image-embedding/sync'
import { reindexProductsById } from '../lib/search/sync'
import { IMAGE_EMBEDDING_MODULE } from '../modules/image-embedding'
import ImageEmbeddingService from '../modules/image-embedding/service'

// Fills in what the product subscriber could not: vectors missing because the
// visual search service was down, rows from an older model version, products
// that existed before image search (the one-off backfill is this same job),
// and rows left behind by removed images or deleted products.
//
// One model call takes ~125 ms and the service runs one at a time, so a run is
// capped; the next run continues where the catalog still needs work.
const JOB_NAME = 'image-embedding-sync'
const CRON_SCHEDULE = '*/10 * * * *'
export const PRODUCT_PAGE = 100
const ROW_PAGE = 1000
export const IMAGES_PER_RUN = 300

const IdRowSchema = z.object({ id: z.string() })
const EmbeddingRowSchema = z.object({ id: z.string(), product_id: z.string() })

type RunSummary = {
  embedded: number
  skipped: number
  deleted: number
  reindexed: number
  stoppedBy: 'done' | 'budget' | 'unavailable'
}

async function reindexChanged(container: MedusaContainer, productIds: string[]): Promise<number> {
  if (productIds.length) {
    await reindexProductsById(container, productIds)
  }
  return productIds.length
}

async function embedPublishedProducts(
  container: MedusaContainer,
  summary: RunSummary,
  seen: Set<string>
): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve<Query>(ContainerRegistrationKeys.QUERY)
  let budget = IMAGES_PER_RUN

  await walkKeysetPages(
    PRODUCT_PAGE,
    async (afterId) => {
      const { data } = await query.graph({
        entity: 'product',
        fields: ['id'],
        filters:
          afterId === null
            ? { status: ProductStatus.PUBLISHED }
            : { status: ProductStatus.PUBLISHED, id: { $gt: afterId } },
        pagination: { take: PRODUCT_PAGE, order: { id: 'ASC' } },
      })
      return parseRows(IdRowSchema, data)
    },
    async (rows): Promise<StepOutcome> => {
      const ids = rows.map((row) => row.id)
      ids.forEach((id) => seen.add(id))
      const result = await syncProductImageEmbeddings(container, ids, { imageBudget: budget })
      summary.embedded += result.embedded
      summary.skipped += result.skipped
      summary.deleted += result.deleted
      summary.reindexed += await reindexChanged(container, result.changedProductIds)
      budget -= result.embedded + result.skipped

      if (result.unavailable) {
        summary.stoppedBy = 'unavailable'
        logger.error(`[${JOB_NAME}] visual search service unavailable:`, result.unavailable)
        return STEP.stop
      }
      if (result.remaining > 0 || budget <= 0) {
        summary.stoppedBy = 'budget'
        return STEP.stop
      }
      return STEP.continue
    }
  )
}

// Products that hold vectors but were not walked above (deleted or no longer
// published): only their stale rows are dropped, nothing is embedded.
async function sweepOtherProducts(
  container: MedusaContainer,
  summary: RunSummary,
  seen: Set<string>
): Promise<void> {
  const service = container.resolve<ImageEmbeddingService>(IMAGE_EMBEDDING_MODULE)
  const others = new Set<string>()
  await walkKeysetPages(
    ROW_PAGE,
    async (afterId) =>
      parseRows(
        EmbeddingRowSchema,
        await service.listImageEmbeddings(afterId === null ? {} : { id: { $gt: afterId } }, {
          select: ['id', 'product_id'],
          take: ROW_PAGE,
          order: { id: 'ASC' },
        })
      ),
    async (rows): Promise<StepOutcome> => {
      rows.filter((row) => !seen.has(row.product_id)).forEach((row) => others.add(row.product_id))
      return STEP.continue
    }
  )

  const ids = [...others]
  const chunks = Array.from({ length: Math.ceil(ids.length / PRODUCT_PAGE) }, (_, i) =>
    ids.slice(i * PRODUCT_PAGE, (i + 1) * PRODUCT_PAGE)
  )
  await forEachInSequence(chunks, async (chunk): Promise<StepOutcome> => {
    const result = await syncProductImageEmbeddings(container, chunk, { imageBudget: 0 })
    summary.deleted += result.deleted
    summary.reindexed += await reindexChanged(container, result.changedProductIds)
    return STEP.continue
  })
}

export default async function imageEmbeddingSyncJob(container: MedusaContainer): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const summary: RunSummary = { embedded: 0, skipped: 0, deleted: 0, reindexed: 0, stoppedBy: 'done' }
  const seen = new Set<string>()

  try {
    await embedPublishedProducts(container, summary, seen)
    if (summary.stoppedBy === 'done') {
      await sweepOtherProducts(container, summary, seen)
    }
    if (summary.embedded || summary.skipped || summary.deleted) {
      logger.info(
        `[${JOB_NAME}] embedded ${summary.embedded}, skipped ${summary.skipped}, deleted ${summary.deleted}, reindexed ${summary.reindexed} (${summary.stoppedBy})`
      )
    }
  } catch (error) {
    logger.error(
      `[${JOB_NAME}] failed:`,
      error instanceof Error ? error : new Error(String(error))
    )
  }
}

export const config = {
  name: JOB_NAME,
  schedule: CRON_SCHEDULE,
}
