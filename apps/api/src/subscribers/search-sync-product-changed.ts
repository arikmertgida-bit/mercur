import { SubscriberArgs, SubscriberConfig } from '@medusajs/framework'
import { ContainerRegistrationKeys } from '@medusajs/framework/utils'

import { syncProductImageEmbeddings } from '../lib/image-embedding/sync'
import { reindexProductsById } from '../lib/search/sync'

// New or changed product images are embedded before the reindex so the one
// document write carries `_vectors.image`. If the visual search service is
// down the product is still indexed (without the missing vectors), the error
// is logged and rethrown, and the image-embedding-sync job fills them in.
export default async function searchSyncProductChangedHandler({
  event,
  container,
}: SubscriberArgs<{ id: string }>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)

  let embeddingError: Error | null = null
  try {
    const result = await syncProductImageEmbeddings(container, [event.data.id])
    embeddingError = result.unavailable
  } catch (error) {
    embeddingError = error instanceof Error ? error : new Error(String(error))
  }
  if (embeddingError) {
    logger.error(`Image embedding failed for product ${event.data.id}:`, embeddingError)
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
