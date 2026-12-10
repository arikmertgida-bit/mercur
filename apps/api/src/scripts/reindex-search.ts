import type { Query } from "@medusajs/framework"
import { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ProductStatus } from "@mercurjs/types"

import {
  indexProductPage,
  loadDefaultSalesChannelId,
  loadRegions,
} from "../lib/search/reindex"
import { searchProductFields } from "../lib/search/build-docs"
import { STEP, StepOutcome, walkKeysetPages } from "@mercurjs/core/utils/sequential"

/**
 * One-time full backfill for the Meilisearch product index. Needed whenever
 * a new field is added to `searchProductFields`/`buildProductDocs` (most
 * recently: `seller_closed_from_ts`/`seller_closed_to_ts`) — the incremental
 * subscribers (`search-sync-product-changed`, `search-sync-seller-updated`,
 * ...) only ever re-sync documents whose *source row* changed, so already-
 * indexed products keep their stale doc shape until something re-touches
 * them. Existing filters that read a newly-added field always treat a
 * missing field as "doesn't match" (see `meilisearch-client.ts`), so
 * skipping this backfill after a schema change silently hides every
 * not-yet-reindexed product from every filtered search surface.
 *
 * Run:
 *   bun --cwd apps/api run medusa exec ./src/scripts/reindex-search.ts
 */
export const BATCH_SIZE = 500

export default async function reindexSearch({ container }: ExecArgs) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve<Query>(ContainerRegistrationKeys.QUERY)

  const [regions, defaultSalesChannelId] = await Promise.all([
    loadRegions(container),
    loadDefaultSalesChannelId(container),
  ])

  let total = 0

  await walkKeysetPages(
    BATCH_SIZE,
    async (afterId) => {
      const { data: products } = await query.graph({
        entity: "product",
        fields: searchProductFields,
        filters:
          afterId === null
            ? { status: ProductStatus.PUBLISHED }
            : { status: ProductStatus.PUBLISHED, id: { $gt: afterId } },
        pagination: { take: BATCH_SIZE, order: { id: "ASC" } },
      })
      return products
    },
    async (products): Promise<StepOutcome> => {
      await indexProductPage(container, products, regions, defaultSalesChannelId)
      total += products.length
      logger.info(`[reindex-search] indexed ${String(total)} product(s) so far`)
      return STEP.continue
    }
  )

  logger.info(`[reindex-search] done — ${String(total)} product(s) reindexed`)
}
