import { MedusaContainer } from '@medusajs/framework/types'
import { z } from 'zod'

import { parseRows } from '../graph-schemas'
import { IMAGE_EMBEDDING_MODULE } from '../../modules/image-embedding'
import { PendingReason } from '../../modules/image-embedding/constants'
import ImageEmbeddingService from '../../modules/image-embedding/service'

const QueuedRowSchema = z.object({ id: z.string(), product_id: z.string(), marks: z.number() })

async function writePending(
  service: ImageEmbeddingService,
  productIds: string[],
  reason: PendingReason
): Promise<void> {
  const existing = parseRows(
    QueuedRowSchema,
    await service.listImageEmbeddingPendings(
      { product_id: productIds },
      { select: ['id', 'product_id', 'marks'] }
    )
  )
  if (existing.length) {
    await service.updateImageEmbeddingPendings(
      existing.map((row) => ({ id: row.id, reason, marks: row.marks + 1 }))
    )
  }
  const queued = new Set(existing.map((row) => row.product_id))
  const missing = productIds.filter((id) => !queued.has(id))
  if (missing.length) {
    await service.createImageEmbeddingPendings(missing.map((product_id) => ({ product_id, reason })))
  }
}

// Queues products for the image-embedding-sync job. A product already queued
// is marked again, so a job run that was syncing it at the same moment keeps
// the row. A second try covers the races with another writer or with the job
// removing the row in between (unique product_id, update of a removed row).
export async function markProductsPending(
  container: MedusaContainer,
  productIds: string[],
  reason: PendingReason
): Promise<void> {
  const ids = Array.from(new Set(productIds))
  if (!ids.length) {
    return
  }
  const service = container.resolve<ImageEmbeddingService>(IMAGE_EMBEDDING_MODULE)
  try {
    await writePending(service, ids, reason)
  } catch {
    await writePending(service, ids, reason)
  }
}
