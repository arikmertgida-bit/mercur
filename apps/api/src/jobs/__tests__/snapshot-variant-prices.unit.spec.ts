import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { getIstanbulDateString } from "../../lib/reference-price"
import { VARIANT_PRICE_HISTORY_MODULE } from "../../modules/variant-price-history"
import { snapshotVariantPricesWorkflow } from "../../workflows/snapshot-variant-prices"
import snapshotVariantPricesJob, {
  CRON_SCHEDULE,
  EligibleVariant,
  SNAPSHOT_DONE_TTL_SECONDS,
  SNAPSHOT_PAGE_SIZE,
  buildSnapshotsForDay,
  selectVariantsWithoutSnapshot,
  snapshotDoneCacheKey,
} from "../snapshot-variant-prices"

jest.mock("../../workflows/snapshot-variant-prices", () => ({
  snapshotVariantPricesWorkflow: jest.fn(),
}))

const VARIANTS: EligibleVariant[] = [
  { variantId: "variant_a", sellerId: "seller_1" },
  { variantId: "variant_b", sellerId: "seller_1" },
  { variantId: "variant_c", sellerId: "seller_2" },
]

describe("snapshot-variant-prices schedule", () => {
  it("runs at the start of every hour, so a backend that was down at 00:00 Istanbul still records the day within an hour of starting", () => {
    // Reproduces the live gaps (21-23 Nov, 28-30 Nov, 3-7 Dec 2026): the job
    // ran only at 21:00 UTC, so any day the backend was not running at that
    // exact minute was never recorded and blocked discounts for ten days.
    const [minute, hour, dayOfMonth, month, dayOfWeek] = CRON_SCHEDULE.split(" ")

    expect(minute).toBe("0")
    expect(hour).toBe("*")
    expect(dayOfMonth).toBe("*")
    expect(month).toBe("*")
    expect(dayOfWeek).toBe("*")
  })
})

describe("selectVariantsWithoutSnapshot", () => {
  it("skips every variant already recorded for the day, so a repeat run never writes the day twice", () => {
    expect(
      selectVariantsWithoutSnapshot(VARIANTS, new Set(["variant_a", "variant_c"]))
    ).toEqual([{ variantId: "variant_b", sellerId: "seller_1" }])
  })

  it("returns nothing when the whole day is already recorded", () => {
    expect(
      selectVariantsWithoutSnapshot(
        VARIANTS,
        new Set(["variant_a", "variant_b", "variant_c"])
      )
    ).toEqual([])
  })
})

describe("buildSnapshotsForDay", () => {
  it("records only today's resolvable price, one row per variant", () => {
    const prices = new Map<string, number>([
      ["variant_a", 1200],
      ["variant_c", 0],
    ])

    expect(buildSnapshotsForDay(VARIANTS, prices, "try", "2026-12-08")).toEqual([
      {
        variant_id: "variant_a",
        seller_id: "seller_1",
        currency_code: "try",
        amount: 1200,
        captured_date: "2026-12-08",
      },
      {
        variant_id: "variant_c",
        seller_id: "seller_2",
        currency_code: "try",
        amount: 0,
        captured_date: "2026-12-08",
      },
    ])
  })
})

type GraphArgs = { entity: string }

const buildContainer = (options: {
  cached?: unknown
  cacheGetFails?: boolean
  productQueryFails?: boolean
}) => {
  const graph = jest.fn(async ({ entity }: GraphArgs) => {
    if (entity === "region") {
      return { data: [{ id: "reg_1", currency_code: "try" }] }
    }
    if (entity === "product") {
      if (options.productQueryFails) {
        throw new Error("database unavailable")
      }
      return {
        data: [
          {
            id: "prod_1",
            variants: [{ id: "variant_a" }],
            sellers: [{ id: "seller_1", status: "open", closed_from: null, closed_to: null }],
          },
        ],
      }
    }
    if (entity === "product_variant") {
      return { data: [{ id: "variant_a", calculated_price: { calculated_amount: 1200 } }] }
    }
    return { data: [] }
  })
  const cache = {
    get: jest.fn(async () => {
      if (options.cacheGetFails) {
        throw new Error("redis unavailable")
      }
      return options.cached ?? null
    }),
    set: jest.fn(async () => undefined),
  }
  const history = { listVariantPriceSnapshots: jest.fn(async () => []) }
  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
  const services: Record<string, unknown> = {
    [ContainerRegistrationKeys.LOGGER]: logger,
    [ContainerRegistrationKeys.QUERY]: { graph },
    [Modules.CACHE]: cache,
    [VARIANT_PRICE_HISTORY_MODULE]: history,
  }
  const container = { resolve: (key: string) => services[key] } as unknown as MedusaContainer
  return { container, graph, cache, logger }
}

describe("snapshot-variant-prices daily marker", () => {
  const run = jest.fn(async () => ({ result: [] }))

  beforeEach(() => {
    run.mockClear()
    jest.mocked(snapshotVariantPricesWorkflow).mockReturnValue({ run } as never)
  })

  it("does not scan the catalogue again once today is marked done, so the other 23 hourly runs cost one cache read", async () => {
    const { container, graph, cache } = buildContainer({ cached: true })

    await snapshotVariantPricesJob(container)

    expect(cache.get).toHaveBeenCalledWith(snapshotDoneCacheKey(getIstanbulDateString(new Date())))
    expect(graph).not.toHaveBeenCalled()
    expect(run).not.toHaveBeenCalled()
    expect(cache.set).not.toHaveBeenCalled()
  })

  it("marks the day done with an explicit TTL after a complete run (cache-redis drops a key after 30 s without one)", async () => {
    const { container, cache } = buildContainer({})

    await snapshotVariantPricesJob(container)

    expect(run).toHaveBeenCalledTimes(1)
    expect(cache.set).toHaveBeenCalledWith(
      snapshotDoneCacheKey(getIstanbulDateString(new Date())),
      true,
      SNAPSHOT_DONE_TTL_SECONDS
    )
    expect(SNAPSHOT_DONE_TTL_SECONDS).toBeGreaterThanOrEqual(24 * 60 * 60)
  })

  it("leaves the day unmarked when the run fails, so the next hour finishes it", async () => {
    const { container, cache, logger } = buildContainer({ productQueryFails: true })

    await snapshotVariantPricesJob(container)

    expect(cache.set).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalled()
  })

  it("still records the day when the cache cannot be read", async () => {
    const { container, cache } = buildContainer({ cacheGetFails: true })

    await snapshotVariantPricesJob(container)

    expect(run).toHaveBeenCalledTimes(1)
    expect(cache.set).toHaveBeenCalled()
  })

  it("keys the marker by Istanbul day, so tomorrow is never mistaken for done", () => {
    expect(snapshotDoneCacheKey("2026-12-08")).not.toBe(snapshotDoneCacheKey("2026-12-09"))
  })
})

type ProductGraphArgs = {
  entity: string
  filters?: { id?: string | string[] | { $gt: string }; status?: string }
  pagination?: { skip?: number; take?: number; order?: Record<string, string> }
}

const productRow = (index: number) => ({
  id: `prod_${String(index).padStart(4, "0")}`,
  variants: [{ id: `variant_${String(index).padStart(4, "0")}` }],
  sellers: [{ id: "seller_1", status: "open", closed_from: null, closed_to: null }],
})

describe("snapshot-variant-prices catalogue walk", () => {
  const events: string[] = []
  const run = jest.fn(async () => {
    events.push("write")
    return { result: [] }
  })
  const catalogue = Array.from({ length: SNAPSHOT_PAGE_SIZE + 1 }, (_, index) => productRow(index))

  const buildWalkContainer = () => {
    const productCalls: ProductGraphArgs[] = []
    const graph = jest.fn(async (args: ProductGraphArgs) => {
      if (args.entity === "region") {
        return { data: [{ id: "reg_1", currency_code: "try" }] }
      }
      if (args.entity === "product") {
        productCalls.push(args)
        events.push("read products")
        const idFilter = args.filters?.id
        const afterId = idFilter && typeof idFilter === "object" && "$gt" in idFilter ? idFilter.$gt : null
        const take = args.pagination?.take ?? catalogue.length
        return {
          data: catalogue.filter((row) => afterId === null || row.id > afterId).slice(0, take),
        }
      }
      if (args.entity === "product_variant") {
        const ids = Array.isArray(args.filters?.id) ? args.filters.id : []
        return { data: ids.map((id) => ({ id, calculated_price: { calculated_amount: 100 } })) }
      }
      return { data: [] }
    })
    const cache = { get: jest.fn(async () => null), set: jest.fn(async () => undefined) }
    const history = { listVariantPriceSnapshots: jest.fn(async () => []) }
    const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
    const services: Record<string, unknown> = {
      [ContainerRegistrationKeys.LOGGER]: logger,
      [ContainerRegistrationKeys.QUERY]: { graph },
      [Modules.CACHE]: cache,
      [VARIANT_PRICE_HISTORY_MODULE]: history,
    }
    const container = { resolve: (key: string) => services[key] } as unknown as MedusaContainer
    return { container, productCalls, cache, logger }
  }

  beforeEach(() => {
    events.length = 0
    run.mockClear()
    jest.mocked(snapshotVariantPricesWorkflow).mockReturnValue({ run } as never)
  })

  it("pages the catalogue by id (after the last id, ordered by id) instead of an offset that slows down on every page", async () => {
    const { container, productCalls } = buildWalkContainer()

    await snapshotVariantPricesJob(container)

    expect(productCalls).toHaveLength(2)
    productCalls.forEach((call) => {
      expect(call.pagination?.skip ?? 0).toBe(0)
      expect(call.pagination?.order).toEqual({ id: "ASC" })
      expect(call.pagination?.take).toBe(SNAPSHOT_PAGE_SIZE)
      expect(call.filters?.status).toBe("published")
    })
    expect(productCalls[0].filters?.id).toBeUndefined()
    expect(productCalls[1].filters?.id).toEqual({ $gt: catalogue[SNAPSHOT_PAGE_SIZE - 1].id })
  })

  it("records each page before reading the next, so a run holds one page in memory and not the whole catalogue", async () => {
    const { container } = buildWalkContainer()

    await snapshotVariantPricesJob(container)

    expect(events).toEqual(["read products", "write", "read products", "write"])
  })

  it("marks the day once, after the last page, and logs one total per currency", async () => {
    const { container, cache, logger } = buildWalkContainer()

    await snapshotVariantPricesJob(container)

    expect(cache.set).toHaveBeenCalledTimes(1)
    expect(logger.info).toHaveBeenCalledWith(
      expect.stringContaining(`recorded ${catalogue.length} price snapshots`)
    )
  })
})
