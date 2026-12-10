import type { Query } from '@medusajs/framework'
import { MedusaContainer } from '@medusajs/framework/types'
import { ContainerRegistrationKeys } from '@medusajs/framework/utils'
import { forEachInSequence, STEP, StepOutcome } from '@mercurjs/core/utils/sequential'

import {
  IndexedProductPromotion,
  loadActiveProductPromotions,
  loadUpcomingProductPromotions,
  matchCampaignIds,
  matchProductPromotions,
  PromotionMatchableProduct,
  promotionsInSellerScope,
} from '../lib/search/promotion-index'
import { IndexedPromotionCoverage, listIndexedPromotionCoverage } from '../lib/search/meilisearch-client'
import { getProductIdsForSeller, reindexProductsById } from '../lib/search/sync'
import { presentItems } from "../lib/graph-list"

// Medusa's promotion/campaign workflows (create/update/delete, in this
// framework version) never emit a domain event — same situation as
// inventory levels (see search-sync-stock-changed.ts). A campaign also
// starts/ends purely by its `starts_at`/`ends_at` dates passing, which no
// event could fire for even if one existed. A scheduled reconciliation job
// is therefore the only way to keep `promotion_types`/`campaign_ids`/
// `upcoming_campaign_ids` correct.
//
// What the index shows now is read from the index itself, not remembered
// from an earlier run: a remembered snapshot is lost when the backend is down
// (or the cache is flushed) past a campaign's end, and the ended campaign
// then stays on its products for good.
//
// Cost is bounded by the catalog of sellers who have an active or upcoming
// product-targeting promotion, or whose products the index still shows as
// covered. A platform promotion (no seller) can discount every seller's
// products, so while one is active or upcoming every seller is scanned.
const JOB_NAME = 'search-sync-promotions'
const CRON_SCHEDULE = '*/5 * * * *'

type ProductCoverage = {
  kinds: string[]
  campaigns: string[]
  upcoming: string[]
}
type SellerSnapshot = Record<string, ProductCoverage>

function indexedSnapshotBySeller(covered: IndexedPromotionCoverage[]): Map<string, SellerSnapshot> {
  const bySeller = new Map<string, SellerSnapshot>()
  for (const doc of covered) {
    if (doc.sellerId === null) {
      continue
    }
    const snapshot = bySeller.get(doc.sellerId) ?? {}
    snapshot[doc.id] = { kinds: doc.kinds, campaigns: doc.campaigns, upcoming: doc.upcoming }
    bySeller.set(doc.sellerId, snapshot)
  }
  return bySeller
}

const EMPTY_COVERAGE: ProductCoverage = { kinds: [], campaigns: [], upcoming: [] }

function sameMembers(a: string[], b: string[]): boolean {
  if (a.length !== b.length) {
    return false
  }
  const sortedB = [...b].sort()
  return [...a].sort().every((value, i) => value === sortedB[i])
}

function coverageEqual(a: ProductCoverage | undefined, b: ProductCoverage): boolean {
  if (!a) {
    return false
  }
  return (
    sameMembers(a.kinds, b.kinds) &&
    sameMembers(a.campaigns, b.campaigns) &&
    sameMembers(a.upcoming, b.upcoming)
  )
}

async function computeSellerCoverage(
  container: MedusaContainer,
  sellerId: string,
  activePromotions: IndexedProductPromotion[],
  upcomingPromotions: IndexedProductPromotion[]
): Promise<SellerSnapshot> {
  const query = container.resolve<Query>(ContainerRegistrationKeys.QUERY)
  const sellerPromotions = promotionsInSellerScope(activePromotions, sellerId)
  const sellerUpcomingPromotions = promotionsInSellerScope(upcomingPromotions, sellerId)
  if (!sellerPromotions.length && !sellerUpcomingPromotions.length) {
    return {}
  }

  const productIds = await getProductIdsForSeller(container, sellerId)
  if (!productIds.length) {
    return {}
  }

  const { data: products } = await query.graph({
    entity: 'product',
    fields: ['id', 'categories.id', 'collection_id', 'type_id', 'tags.id'],
    filters: { id: productIds, status: 'published' },
  })

  const snapshot: SellerSnapshot = {}
  for (const product of products) {
    const matchable: PromotionMatchableProduct = {
      id: product.id,
      category_ids: presentItems(product.categories).map((c) => c.id),
      collection_id: product.collection_id ?? null,
      type_id: product.type_id ?? null,
      tag_ids: presentItems(product.tags).map((t) => t.id),
    }
    const { promotion_types, campaign_ids } = matchProductPromotions(
      matchable,
      sellerPromotions
    )
    const upcoming = matchCampaignIds(matchable, sellerUpcomingPromotions)
    if (promotion_types.length || upcoming.length) {
      snapshot[product.id] = { kinds: promotion_types, campaigns: campaign_ids, upcoming }
    }
  }

  return snapshot
}

async function listSellerIds(container: MedusaContainer): Promise<string[]> {
  const query = container.resolve<Query>(ContainerRegistrationKeys.QUERY)
  const { data: sellers } = await query.graph({ entity: 'seller', fields: ['id'] })
  return sellers.map((seller: { id: string }) => seller.id)
}

export default async function searchSyncPromotionsJob(
  container: MedusaContainer
): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)

  try {
    const [activePromotions, upcomingPromotions, indexedCoverage] = await Promise.all([
      loadActiveProductPromotions(container),
      loadUpcomingProductPromotions(container),
      listIndexedPromotionCoverage(),
    ])
    const indexedBySeller = indexedSnapshotBySeller(indexedCoverage)

    const promotions = [...activePromotions, ...upcomingPromotions]
    const activeSellerIds = new Set(
      promotions.some((p) => p.sellerId === null)
        ? await listSellerIds(container)
        : promotions.map((p) => p.sellerId).filter((id): id is string => id !== null)
    )
    // Sellers whose products the index still shows as covered are scanned
    // even with nothing active now — that's exactly the "last promotion just
    // ended" case, and the only way to clear their stale coverage.
    const sellerIdsToScan = new Set([...activeSellerIds, ...indexedBySeller.keys()])
    // A covered document without a seller can't be matched to a scan; it is
    // rebuilt from the database as it is.
    const changedProductIds = new Set<string>(
      indexedCoverage.filter((doc) => doc.sellerId === null).map((doc) => doc.id)
    )

    await forEachInSequence([...sellerIdsToScan], async (sellerId): Promise<StepOutcome> => {
      const sellerSnapshot = await computeSellerCoverage(
        container,
        sellerId,
        activePromotions,
        upcomingPromotions
      )
      const previousSellerSnapshot = indexedBySeller.get(sellerId) ?? {}
      const productIds = new Set([
        ...Object.keys(sellerSnapshot),
        ...Object.keys(previousSellerSnapshot),
      ])
      for (const productId of productIds) {
        if (!coverageEqual(previousSellerSnapshot[productId], sellerSnapshot[productId] ?? EMPTY_COVERAGE)) {
          changedProductIds.add(productId)
        }
      }
      return STEP.continue
    })

    if (changedProductIds.size) {
      await reindexProductsById(container, [...changedProductIds])
    }
  } catch (error) {
    logger.error(
      `[${JOB_NAME}] failed to sync promotion coverage to the search index:`,
      error instanceof Error ? error : new Error(String(error))
    )
  }
}

export const config = {
  name: JOB_NAME,
  schedule: CRON_SCHEDULE,
}
