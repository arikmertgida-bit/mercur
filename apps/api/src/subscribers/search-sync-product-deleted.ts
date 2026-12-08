import { SubscriberArgs, SubscriberConfig } from '@medusajs/framework'
import { ContainerRegistrationKeys } from '@medusajs/framework/utils'

import { removeProductImageEmbeddings } from '../lib/image-embedding/sync'
import { removeProducts } from '../lib/search/sync'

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
