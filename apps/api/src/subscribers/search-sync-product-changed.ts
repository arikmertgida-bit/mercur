import { SubscriberArgs, SubscriberConfig } from '@medusajs/framework'
import { Logger, MedusaContainer } from '@medusajs/framework/types'
import { ContainerRegistrationKeys } from '@medusajs/framework/utils'

import { markProductsPending } from '../lib/image-embedding/pending'
import { syncProductImageEmbeddings } from '../lib/image-embedding/sync'
import { reindexProductsById } from '../lib/search/sync'
import { PENDING_REASON } from '../modules/image-embedding/constants'

async function queueForEmbeddingJob(
  container: MedusaContainer,
  logger: Logger,
  productId: string
): Promise<void> {
  try {
    await markProductsPending(container, [productId], PENDING_REASON.embedFailed)
  } catch (error) {
    logger.error(
      `Could not queue product ${productId} for the image-embedding-sync job:`,
      error instanceof Error ? error : new Error(String(error))
    )
  }
}

// New or changed product images are embedded before the reindex so the one
// document write carries `_vectors.image`. If the visual search service is
// down (or an image file cannot be read) the product is still indexed without
// the missing vectors and queued; the image-embedding-sync job finishes it.
export default async function searchSyncProductChangedHandler({
  event,
  container,
}: SubscriberArgs<{ id: string }>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)

  let embeddingError: Error | null = null
  let unfinished = false
  try {
    const result = await syncProductImageEmbeddings(container, [event.data.id])
    embeddingError = result.unavailable
    unfinished = result.incompleteProductIds.length > 0
  } catch (error) {
    embeddingError = error instanceof Error ? error : new Error(String(error))
  }
  if (embeddingError) {
    logger.error(`Image embedding failed for product ${event.data.id}:`, embeddingError)
  }
  if (embeddingError || unfinished) {
    await queueForEmbeddingJob(container, logger, event.data.id)
  }

  try {
    await reindexProductsById(container, [event.data.id])
  } catch (error) {
    logger.error(
      `Search sync failed for product ${event.data.id}:`,
      error instanceof Error ? error : new Error(String(error))
    )
    throw error
  }

  if (embeddingError) {
    throw embeddingError
  }
}

export const config: SubscriberConfig = {
  event: ['product.created', 'product.updated'],
  context: {
    subscriberId: 'search-sync-product-changed-handler',
  },
}
