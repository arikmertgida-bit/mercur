import type { Query } from '@medusajs/framework'
import { Logger, MedusaContainer } from '@medusajs/framework/types'
import { ContainerRegistrationKeys } from '@medusajs/framework/utils'
import { ProductStatus } from '@mercurjs/types'
import { z } from 'zod'

import { parseRows } from '../lib/graph-schemas'
import { markProductsPending } from '../lib/image-embedding/pending'
import { EmbeddingSyncResult, syncProductImageEmbeddings } from '../lib/image-embedding/sync'
import { forEachInSequence, STEP, StepOutcome, walkKeysetPages } from '@mercurjs/core/utils/sequential'
import { reindexProductsById } from '../lib/search/sync'
import { getVisualSearchClient, VisualSearchUnavailableError } from '../lib/visual-search/client'
import { IMAGE_EMBEDDING_MODULE } from '../modules/image-embedding'
import { PASS_PHASE, PENDING_REASON } from '../modules/image-embedding/constants'
import ImageEmbeddingService from '../modules/image-embedding/service'

// Finishes what the product subscribers could not, without walking the
// catalogue every run:
// - image_embedding_pending: products a subscriber queued (service down,
//   unreadable image, failed removal). Worked first, a bounded batch per run.
// - image_embedding_pass: one full walk per model version (the first fill, or
//   re-embedding after a model change), resumed from its cursor and capped
//   per run. Once complete the job only asks the service for its version.
//
// One model call takes ~125 ms and the service runs one at a time, so the
// images embedded per run are capped as well.
const JOB_NAME = 'image-embedding-sync'
const CRON_SCHEDULE = '*/10 * * * *'
export const PRODUCT_PAGE = 100
export const ROW_PAGE = 1000
export const IMAGES_PER_RUN = 300
export const PENDING_PER_RUN = 100
export const PASS_PAGES_PER_RUN = 100

const IdRowSchema = z.object({ id: z.string() })
const EmbeddingRowSchema = z.object({ id: z.string(), product_id: z.string() })
const PendingRowSchema = z.object({
  id: z.string(),
  product_id: z.string(),
  marks: z.number(),
  attempts: z.number(),
})
const PassRowSchema = z.object({
  id: z.string(),
  phase: z.enum([PASS_PHASE.products, PASS_PHASE.sweep]),
  cursor: z.string().nullable(),
  completed_at: z.date().nullable(),
})
type PassRow = z.infer<typeof PassRowSchema>

const STOPPED_BY = {
  done: 'done',
  budget: 'budget',
  pageLimit: 'page limit',
  unavailable: 'unavailable',
} as const
type StoppedBy = (typeof STOPPED_BY)[keyof typeof STOPPED_BY]

const WALK = { end: 'end', stopped: 'stopped' } as const
type WalkOutcome = (typeof WALK)[keyof typeof WALK]

type RunContext = {
  container: MedusaContainer
  logger: Logger
  query: Query
  service: ImageEmbeddingService
  modelVersion: string
  budget: number
  passPages: number
  summary: {
    embedded: number
    skipped: number
    deleted: number
    reindexed: number
    pendingDone: number
    pendingKept: number
    pass: string
    stoppedBy: StoppedBy
  }
}

async function syncBatch(
  ctx: RunContext,
  productIds: string[],
  imageBudget: number
): Promise<EmbeddingSyncResult> {
  const result = await syncProductImageEmbeddings(ctx.container, productIds, {
    imageBudget: Math.max(imageBudget, 0),
    modelVersion: ctx.modelVersion,
  })
  ctx.summary.embedded += result.embedded
  ctx.summary.skipped += result.skipped
  ctx.summary.deleted += result.deleted
  ctx.budget -= result.embedded + result.skipped
  if (result.changedProductIds.length) {
    await reindexProductsById(ctx.container, result.changedProductIds)
    ctx.summary.reindexed += result.changedProductIds.length
  }
  if (result.unavailable) {
    ctx.summary.stoppedBy = STOPPED_BY.unavailable
  } else if (result.remaining > 0) {
    ctx.summary.stoppedBy = STOPPED_BY.budget
  }
  return result
}

// A row is removed only if nobody queued the product again meanwhile (same
// `marks`); an unfinished one gets another attempt and goes to the back.
async function drainPending(ctx: RunContext): Promise<void> {
  const rows = parseRows(
    PendingRowSchema,
    await ctx.service.listImageEmbeddingPendings(
      {},
      {
        select: ['id', 'product_id', 'marks', 'attempts'],
        take: PENDING_PER_RUN,
        order: { updated_at: 'ASC' },
      }
    )
  )
  if (!rows.length) {
    return
  }
  const result = await syncBatch(
    ctx,
    rows.map((row) => row.product_id),
    ctx.budget
  )
  const unfinished = new Set(result.incompleteProductIds)
  const done = rows.filter((row) => !unfinished.has(row.product_id))
  const kept = rows.filter((row) => unfinished.has(row.product_id))
  if (done.length) {
    await ctx.service.deleteImageEmbeddingPendings(done.map((row) => ({ id: row.id, marks: row.marks })))
  }
  if (kept.length) {
    await ctx.service.updateImageEmbeddingPendings(
      kept.map((row) => ({ id: row.id, attempts: row.attempts + 1 }))
    )
  }
  ctx.summary.pendingDone = done.length
  ctx.summary.pendingKept = kept.length
}

async function savePassCursor(ctx: RunContext, pass: PassRow, cursor: string): Promise<StepOutcome> {
  await ctx.service.updateImageEmbeddingPasses({ id: pass.id, cursor })
  ctx.passPages += 1
  ctx.summary.pass = `${pass.phase} after ${cursor}`
  if (ctx.passPages >= PASS_PAGES_PER_RUN) {
    ctx.summary.stoppedBy = STOPPED_BY.pageLimit
    return STEP.stop
  }
  return STEP.continue
}

// Published products in id order. A page is finished (cursor moves past it)
// unless the service went down or the image budget ran out inside it; images
// that could not be read are queued instead of holding the walk.
async function walkPassProducts(ctx: RunContext, pass: PassRow): Promise<WalkOutcome> {
  let outcome: WalkOutcome = WALK.end
  await walkKeysetPages(
    PRODUCT_PAGE,
    async (afterId) => {
      const { data } = await ctx.query.graph({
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
      const result = await syncBatch(
        ctx,
        rows.map((row) => row.id),
        ctx.budget
      )
      if (result.unavailable || result.remaining > 0) {
        outcome = WALK.stopped
        return STEP.stop
      }
      if (result.incompleteProductIds.length) {
        await markProductsPending(ctx.container, result.incompleteProductIds, PENDING_REASON.embedFailed)
      }
      const last = rows[rows.length - 1]
      const next = last ? await savePassCursor(ctx, pass, last.id) : STEP.continue
      if (next === STEP.stop) {
        outcome = WALK.stopped
      }
      return next
    },
    pass.cursor
  )
  return outcome
}

// Stored vectors in id order. Only products of the page that are not
// published (deleted, or withdrawn with removed images) are synced, with no
// embedding budget: their stale rows go, nothing is embedded.
async function walkPassSweep(ctx: RunContext, pass: PassRow): Promise<WalkOutcome> {
  let outcome: WalkOutcome = WALK.end
  await walkKeysetPages(
    ROW_PAGE,
    async (afterId) =>
      parseRows(
        EmbeddingRowSchema,
        await ctx.service.listImageEmbeddings(afterId === null ? {} : { id: { $gt: afterId } }, {
          select: ['id', 'product_id'],
          take: ROW_PAGE,
          order: { id: 'ASC' },
        })
      ),
    async (rows): Promise<StepOutcome> => {
      const productIds = Array.from(new Set(rows.map((row) => row.product_id)))
      const { data } = await ctx.query.graph({
        entity: 'product',
        fields: ['id'],
        filters: { id: productIds, status: ProductStatus.PUBLISHED },
      })
      const published = new Set(parseRows(IdRowSchema, data).map((row) => row.id))
      const others = productIds.filter((id) => !published.has(id))
      const chunks = Array.from({ length: Math.ceil(others.length / PRODUCT_PAGE) }, (_, index) =>
        others.slice(index * PRODUCT_PAGE, (index + 1) * PRODUCT_PAGE)
      )
      await forEachInSequence(chunks, async (chunk): Promise<StepOutcome> => {
        await syncBatch(ctx, chunk, 0)
        return STEP.continue
      })
      const last = rows[rows.length - 1]
      const next = last ? await savePassCursor(ctx, pass, last.id) : STEP.continue
      if (next === STEP.stop) {
        outcome = WALK.stopped
      }
      return next
    },
    pass.cursor
  )
  return outcome
}

async function startPass(ctx: RunContext): Promise<PassRow> {
  const older = parseRows(
    IdRowSchema,
    await ctx.service.listImageEmbeddingPasses(
      { model_version: { $ne: ctx.modelVersion } },
      { select: ['id'] }
    )
  )
  if (older.length) {
    await ctx.service.deleteImageEmbeddingPasses(older.map((row) => row.id))
  }
  const created = await ctx.service.createImageEmbeddingPasses({
    model_version: ctx.modelVersion,
    phase: PASS_PHASE.products,
    cursor: null,
    completed_at: null,
  })
  ctx.logger.info(
    `[${JOB_NAME}] full pass started for model ${ctx.modelVersion} (first fill or model change)`
  )
  const [pass] = parseRows(PassRowSchema, [created])
  if (!pass) {
    throw new Error(`[${JOB_NAME}] created pass could not be read back`)
  }
  return pass
}

async function advancePass(ctx: RunContext): Promise<void> {
  const [found] = parseRows(
    PassRowSchema,
    await ctx.service.listImageEmbeddingPasses(
      { model_version: ctx.modelVersion },
      { select: ['id', 'phase', 'cursor', 'completed_at'], take: 1 }
    )
  )
  if (found?.completed_at) {
    ctx.summary.pass = 'complete'
    return
  }
  let pass = found ?? (await startPass(ctx))
  ctx.summary.pass = `${pass.phase} after ${pass.cursor ?? 'start'}`

  if (pass.phase === PASS_PHASE.products) {
    if ((await walkPassProducts(ctx, pass)) === WALK.stopped) {
      return
    }
    await ctx.service.updateImageEmbeddingPasses({ id: pass.id, phase: PASS_PHASE.sweep, cursor: null })
    pass = { ...pass, phase: PASS_PHASE.sweep, cursor: null }
    ctx.summary.pass = 'sweep after start'
  }
  if ((await walkPassSweep(ctx, pass)) === WALK.stopped) {
    return
  }
  await ctx.service.updateImageEmbeddingPasses({ id: pass.id, cursor: null, completed_at: new Date() })
  ctx.summary.pass = 'complete'
}

async function liveModelVersion(): Promise<string | VisualSearchUnavailableError> {
  try {
    return await getVisualSearchClient().modelVersion()
  } catch (error) {
    if (error instanceof VisualSearchUnavailableError) {
      return error
    }
    throw error
  }
}

export default async function imageEmbeddingSyncJob(container: MedusaContainer): Promise<void> {
  const logger = container.resolve<Logger>(ContainerRegistrationKeys.LOGGER)

  try {
    const modelVersion = await liveModelVersion()
    if (modelVersion instanceof VisualSearchUnavailableError) {
      logger.warn(`[${JOB_NAME}] visual search service unavailable (${modelVersion.reason}); next run retries`)
      return
    }

    const ctx: RunContext = {
      container,
      logger,
      query: container.resolve<Query>(ContainerRegistrationKeys.QUERY),
      service: container.resolve<ImageEmbeddingService>(IMAGE_EMBEDDING_MODULE),
      modelVersion,
      budget: IMAGES_PER_RUN,
      passPages: 0,
      summary: {
        embedded: 0,
        skipped: 0,
        deleted: 0,
        reindexed: 0,
        pendingDone: 0,
        pendingKept: 0,
        pass: 'not checked',
        stoppedBy: STOPPED_BY.done,
      },
    }

    await drainPending(ctx)
    if (ctx.summary.stoppedBy === STOPPED_BY.done) {
      await advancePass(ctx)
    }

    const { summary } = ctx
    const line = `[${JOB_NAME}] model ${modelVersion}: queue ${summary.pendingDone} done, ${summary.pendingKept} kept; pass ${summary.pass}; embedded ${summary.embedded}, skipped ${summary.skipped}, deleted ${summary.deleted}, reindexed ${summary.reindexed} (${summary.stoppedBy})`
    if (summary.stoppedBy === STOPPED_BY.unavailable) {
      logger.warn(line)
    } else {
      logger.info(line)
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
