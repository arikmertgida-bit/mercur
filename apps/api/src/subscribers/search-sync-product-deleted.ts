import { SubscriberArgs, SubscriberConfig } from '@medusajs/framework'
import { ContainerRegistrationKeys } from '@medusajs/framework/utils'

import { markProductsPending } from '../lib/image-embedding/pending'
import { removeProductImageEmbeddings } from '../lib/image-embedding/sync'
import { removeProducts } from '../lib/search/sync'
import { PENDING_REASON } from '../modules/image-embedding/constants'

export default async function searchSyncProductDeletedHandler({
  event,
  container,
}: SubscriberArgs<{ id: string }>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)

  const failures: Error[] = []
  try {
    await removeProducts([event.data.id])
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error))
    logger.error(`Search index removal failed for product ${event.data.id}:`, err)
    failures.push(err)
  }

  try {
    await removeProductImageEmbeddings(container, [event.data.id])
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error))
    logger.error(`Image embedding removal failed for product ${event.data.id}:`, err)
    failures.push(err)
    // The image-embedding-sync job drops the rows of a product that is gone.
    try {
      await markProductsPending(container, [event.data.id], PENDING_REASON.removeFailed)
    } catch (queueError) {
      logger.error(
        `Could not queue product ${event.data.id} for the image-embedding-sync job:`,
        queueError instanceof Error ? queueError : new Error(String(queueError))
      )
    }
  }

  const [firstFailure] = failures
  if (firstFailure) {
    throw firstFailure
  }
}

export const config: SubscriberConfig = {
  event: 'product.deleted',
  context: {
    subscriberId: 'search-sync-product-deleted-handler',
  },
}
