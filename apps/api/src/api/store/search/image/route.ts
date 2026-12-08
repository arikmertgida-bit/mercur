import { MedusaRequest, MedusaResponse } from '@medusajs/framework/http'
import type { Query } from '@medusajs/framework'
import type { Logger } from '@medusajs/framework/types'
import { ContainerRegistrationKeys, QueryContext } from '@medusajs/framework/utils'

import { hydrateOrderedProducts } from '../../../../lib/catalog-hydration'
import { loadCatalogPromotionPricing } from '../../../../lib/catalog-promotions'
import { resolveRegionByCountryCode } from '../../../../lib/resolve-region'
import { searchProductsByImageVector } from '../../../../lib/search/meilisearch-client'
import { getVisualSearchClient } from '../../../../lib/visual-search/client'
import { detectImageMime } from '../../../../lib/visual-search/constants'
import {
  EMPTY_BODY_ERROR,
  IMAGE_SEARCH_LIMIT,
  IMAGE_SEARCH_SCORE_THRESHOLD,
  ImageSearchHttpError,
  INVALID_QUERY_ERROR,
  MAX_SEARCH_IMAGE_BYTES,
  toImageSearchHttpError,
  UNSUPPORTED_TYPE_ERROR,
} from '../../../../lib/visual-search/image-search'
import { readBodyWithLimit } from '../../../../lib/visual-search/read-body'
import { StoreImageSearchParams } from './validators'

const sendError = (res: MedusaResponse, logger: Logger, error: ImageSearchHttpError): void => {
  logger.warn(`[image-search] ${error.status} ${error.logReason}`)
  res.status(error.status).json({ type: error.type, message: error.message })
}

// The customer's photo lives only in this request's memory: it is sent once to
// kayi_visual_search on the internal network, its vector is used for one
// Meilisearch query, and neither is written, cached or logged anywhere.
export const POST = async (req: MedusaRequest, res: MedusaResponse): Promise<void> => {
  const logger = req.scope.resolve<Logger>(ContainerRegistrationKeys.LOGGER)

  const params = StoreImageSearchParams.safeParse(req.query)
  if (!params.success) {
    req.resume()
    return sendError(res, logger, INVALID_QUERY_ERROR)
  }

  let vector: number[]
  try {
    const bytes = await readBodyWithLimit(req, MAX_SEARCH_IMAGE_BYTES)
    if (bytes.length === 0) {
      return sendError(res, logger, EMPTY_BODY_ERROR)
    }
    // The type comes from the bytes; the Content-Type header is not trusted.
    const mime = detectImageMime(bytes)
    if (!mime) {
      return sendError(res, logger, UNSUPPORTED_TYPE_ERROR)
    }
    vector = (await getVisualSearchClient().embed(bytes, mime)).vector
  } catch (error) {
    const httpError = toImageSearchHttpError(
      error instanceof Error ? error : new Error(String(error))
    )
    if (!httpError) {
      throw error
    }
    return sendError(res, logger, httpError)
  }

  const hits = await searchProductsByImageVector(vector, {
    limit: IMAGE_SEARCH_LIMIT,
    rankingScoreThreshold: IMAGE_SEARCH_SCORE_THRESHOLD,
  })

  const query = req.scope.resolve<Query>(ContainerRegistrationKeys.QUERY)
  const region = await resolveRegionByCountryCode(query, params.data.country_code)
  const pricingContext = region
    ? QueryContext({ currency_code: region.currency_code, region_id: region.id })
    : undefined

  const products = await hydrateOrderedProducts(
    query,
    hits.map((hit) => hit.id),
    pricingContext
  )

  const { promotionsByProductId, referencePrices, campaignWindows } =
    await loadCatalogPromotionPricing(req.scope, query, products, region)

  res.json({
    products,
    count: products.length,
    limit: IMAGE_SEARCH_LIMIT,
    promotions: promotionsByProductId,
    reference_prices: referencePrices,
    campaign_windows: campaignWindows,
  })
}
