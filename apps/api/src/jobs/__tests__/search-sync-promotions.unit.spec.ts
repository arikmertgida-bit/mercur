import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { listIndexedPromotionCoverage } from "../../lib/search/meilisearch-client"
import {
  loadActiveProductPromotions,
  loadUpcomingProductPromotions,
  matchCampaignIds,
  matchProductPromotions,
} from "../../lib/search/promotion-index"
import { getProductIdsForSeller, reindexProductsById } from "../../lib/search/sync"
import searchSyncPromotionsJob from "../search-sync-promotions"

jest.mock("../../lib/search/meilisearch-client", () => ({
  listIndexedPromotionCoverage: jest.fn(),
}))
jest.mock("../../lib/search/sync", () => ({
  getProductIdsForSeller: jest.fn(),
  reindexProductsById: jest.fn(),
}))
jest.mock("../../lib/search/promotion-index", () => ({
  ...jest.requireActual("../../lib/search/promotion-index"),
  loadActiveProductPromotions: jest.fn(),
  loadUpcomingProductPromotions: jest.fn(),
  matchProductPromotions: jest.fn(),
  matchCampaignIds: jest.fn(),
}))

const SELLER = "sel_ornek"
const PRODUCT = "prod_saat"
const CAMPAIGN = "procamp_7gun"

const activePromotion = {
  id: "promo_1",
  sellerId: SELLER,
  kind: "percentage_off_product",
  campaignId: CAMPAIGN,
}

// The cache stands for a coverage snapshot that expired while the backend
// was down (or Redis was flushed): it answers nothing.
const setup = () => {
  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
  const cache = { get: jest.fn(async () => null), set: jest.fn(async () => undefined) }
  const graph = jest.fn(async () => ({ data: [{ id: PRODUCT, categories: [], collection_id: null, type_id: null, tags: [] }] }))
  const services: Record<string, object> = {
    [ContainerRegistrationKeys.LOGGER]: logger,
    [ContainerRegistrationKeys.QUERY]: { graph },
    [Modules.CACHE]: cache,
  }
  const container = { resolve: (key: string) => services[key] } as unknown as MedusaContainer
  return { container, logger }
}

describe("searchSyncPromotionsJob", () => {
  beforeEach(() => {
    jest.mocked(loadUpcomingProductPromotions).mockResolvedValue([])
    jest.mocked(getProductIdsForSeller).mockResolvedValue([PRODUCT])
    jest.mocked(reindexProductsById).mockResolvedValue(undefined)
    jest.mocked(matchCampaignIds).mockReturnValue([])
  })

  afterEach(() => {
    jest.resetAllMocks()
  })

  it("clears a campaign that ended while no earlier run is remembered, because the index still claims it", async () => {
    jest.mocked(loadActiveProductPromotions).mockResolvedValue([])
    jest.mocked(listIndexedPromotionCoverage).mockResolvedValue([
      { id: PRODUCT, sellerId: SELLER, kinds: ["percentage_off_product"], campaigns: [CAMPAIGN], upcoming: [] },
    ])
    const { container, logger } = setup()

    await searchSyncPromotionsJob(container)

    expect(logger.error).not.toHaveBeenCalled()
    expect(reindexProductsById).toHaveBeenCalledWith(container, [PRODUCT])
  })

  it("leaves a product alone when the index already shows its current campaign", async () => {
    jest.mocked(loadActiveProductPromotions).mockResolvedValue([activePromotion] as never)
    jest.mocked(matchProductPromotions).mockReturnValue({
      promotion_types: ["percentage_off_product"],
      campaign_ids: [CAMPAIGN],
    } as never)
    jest.mocked(listIndexedPromotionCoverage).mockResolvedValue([
      { id: PRODUCT, sellerId: SELLER, kinds: ["percentage_off_product"], campaigns: [CAMPAIGN], upcoming: [] },
    ])
    const { container } = setup()

    await searchSyncPromotionsJob(container)

    expect(reindexProductsById).not.toHaveBeenCalled()
  })

  it("adds a product that a running campaign covers but the index does not show yet", async () => {
    jest.mocked(loadActiveProductPromotions).mockResolvedValue([activePromotion] as never)
    jest.mocked(matchProductPromotions).mockReturnValue({
      promotion_types: ["percentage_off_product"],
      campaign_ids: [CAMPAIGN],
    } as never)
    jest.mocked(listIndexedPromotionCoverage).mockResolvedValue([])
    const { container } = setup()

    await searchSyncPromotionsJob(container)

    expect(reindexProductsById).toHaveBeenCalledWith(container, [PRODUCT])
  })

  it("reindexes a covered document that carries no seller, so it cannot stay stale either", async () => {
    jest.mocked(loadActiveProductPromotions).mockResolvedValue([])
    jest.mocked(listIndexedPromotionCoverage).mockResolvedValue([
      { id: "prod_orphan", sellerId: null, kinds: [], campaigns: [CAMPAIGN], upcoming: [] },
    ])
    const { container } = setup()

    await searchSyncPromotionsJob(container)

    expect(reindexProductsById).toHaveBeenCalledWith(container, ["prod_orphan"])
  })

  it("logs a failed index read instead of throwing", async () => {
    jest.mocked(loadActiveProductPromotions).mockResolvedValue([])
    jest.mocked(listIndexedPromotionCoverage).mockRejectedValue(new Error("meili down"))
    const { container, logger } = setup()

    await expect(searchSyncPromotionsJob(container)).resolves.toBeUndefined()
    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(reindexProductsById).not.toHaveBeenCalled()
  })
})
