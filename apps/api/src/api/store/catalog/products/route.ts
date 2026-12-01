import { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import type { Query } from '@medusajs/framework'
import { ContainerRegistrationKeys, QueryContext } from '@medusajs/framework/utils'

import { hydrateOrderedProducts } from '../../../../lib/catalog-hydration'
import { loadCatalogPromotionPricing } from '../../../../lib/catalog-promotions'
import { loadFacetOrder, toFacetDistribution } from '../../../../lib/facet-distribution'
import { toStringArray } from '../../../../lib/query-params'
import { resolveRegionByCountryCode } from '../../../../lib/resolve-region'
import { searchProducts } from '../../../../lib/search/meilisearch-client'
import { MeilisearchProviderFilters } from '../../../../lib/search/meilisearch-types'
import { StoreGetCatalogProductsParamsType } from './validators'

export const GET = async (
  req: MedusaRequest<never, StoreGetCatalogProductsParamsType>,
  res: MedusaResponse
) => {
  const query = req.scope.resolve<Query>(ContainerRegistrationKeys.QUERY)

  const {
    limit,
    offset,
    country_code,
    collection_id,
    q,
    min_price,
    max_price,
    sort,
    category_id,
    type_id,
    tag_id,
    size,
    color,
    condition,
    promotion_type,
    has_active_campaign,
    has_upcoming_campaign,
  } = req.validatedQuery

  const region = await resolveRegionByCountryCode(query, country_code)

  const filters: MeilisearchProviderFilters = {
    collection_ids: toStringArray(collection_id),
    category_ids: toStringArray(category_id),
    type_ids: toStringArray(type_id),
    tag_ids: toStringArray(tag_id),
    size_values: toStringArray(size),
    color_values: toStringArray(color),
    condition_values: toStringArray(condition),
    promotion_types: toStringArray(promotion_type),
    has_active_campaign,
    has_upcoming_campaign,
    price_min: min_price,
    price_max: max_price,
    sort,
  }

  const searchResult = await searchProducts({
    q,
    limit,
    offset,
    filters,
    context: region ? { region_id: region.id } : undefined,
  })

  const orderedIds = searchResult.hits.map((hit) => hit.id)

  const pricingContext = region
    ? QueryContext({ currency_code: region.currency_code, region_id: region.id })
    : undefined

  const products = await hydrateOrderedProducts(query, orderedIds, pricingContext)

  const { promotionsByProductId, referencePrices, campaignWindows } = await loadCatalogPromotionPricing(
    req.scope,
    query,
    products,
    region
  )

  res.json({
    products,
    count: searchResult.count,
    offset,
    limit,
    facetDistribution: toFacetDistribution(searchResult.facets),
    facetOrder: await loadFacetOrder(query, searchResult.facets),
    // Collection/Type facet values, unlike size/color, need an id distinct
    // from their display label (filtering happens by collection_id/type_id,
    // not by title) — so they're carried as their own {id,label,count}[]
    // fields instead of being folded into the flat, label-keyed
    // `facetDistribution` map.
    collectionFacets: searchResult.facets?.collections ?? [],
    typeFacets: searchResult.facets?.types ?? [],
    promotions: promotionsByProductId,
    reference_prices: referencePrices,
    campaign_windows: campaignWindows,
  })
}
