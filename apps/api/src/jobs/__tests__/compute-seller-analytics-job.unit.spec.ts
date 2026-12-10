import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { MercurModules } from "@mercurjs/types"

import { getIstanbulDateString } from "../../lib/reference-price"
import { SELLER_ANALYTICS_MODULE } from "../../modules/seller-analytics"
import { computeSellerAnalyticsWorkflow } from "../../workflows/compute-seller-analytics"
import computeSellerAnalyticsJob, { SELLER_BATCH_LIMIT } from "../compute-seller-analytics"

jest.mock("../../workflows/compute-seller-analytics", () => ({
  computeSellerAnalyticsWorkflow: jest.fn(),
}))

type WorkflowInput = {
  sellerDailyStats: { seller_id: string; orders_count: number; gross_revenue: number; net_earnings: number }[]
  lowStock: { sellerIds: string[]; items: { seller_id: string }[] }
  platformDailyStat?: { date: string; orders_count: number; gross_revenue: number; commission_earnings: number }
}

type GraphArgs = {
  entity: string
  pagination?: { take?: number }
  filters?: { seller_id?: string | string[]; id?: string[] | { $gt: string } }
}

const SELLER_COUNT = SELLER_BATCH_LIMIT * 2 + 1
const ORDERS_PER_SELLER = 3
const ORDER_TOTAL = 100
const COMMISSION_PER_ORDER = 10

const sellerId = (index: number): string => `sel_${String(index).padStart(4, "0")}`
const orderId = (seller: string, n: number): string => `ord_${seller}_${n}`

const nextMacrotask = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

const setup = (failOnWorkflowRun?: number) => {
  const now = new Date()
  const today = getIstanbulDateString(now)
  const sellers = Array.from({ length: SELLER_COUNT }, (_, index) => sellerId(index))
  const events: string[] = []
  const workflowInputs: WorkflowInput[] = []
  let inFlight = 0
  let peak = 0

  // The three platform counts are sent together on purpose (loadPlatformTotals),
  // so they are left out of the one-at-a-time measure.
  const tracked = async <T>(label: string, work: () => T): Promise<T> => {
    events.push(label)
    const counted = !label.startsWith("count:")
    if (counted) {
      inFlight += 1
      peak = Math.max(peak, inFlight)
    }
    await nextMacrotask()
    if (counted) {
      inFlight -= 1
    }
    return work()
  }

  const graph = jest.fn((args: GraphArgs) =>
    tracked(args.pagination?.take === 1 ? `count:${args.entity}` : `graph:${args.entity}`, () => {
      switch (args.entity) {
        case "seller": {
          const after = args.filters?.id && !Array.isArray(args.filters.id) ? args.filters.id.$gt : null
          return {
            data: sellers
              .filter((id) => after === null || id > after)
              .slice(0, SELLER_BATCH_LIMIT)
              .map((id) => ({ id, status: "open", currency_code: "try" })),
            metadata: { count: SELLER_COUNT },
          }
        }
        case "order_seller": {
          const ids = Array.isArray(args.filters?.seller_id) ? args.filters.seller_id : []
          return {
            data: ids.flatMap((seller) =>
              Array.from({ length: ORDERS_PER_SELLER }, (_, n) => ({ order_id: orderId(seller, n), seller_id: seller }))
            ),
          }
        }
        case "order": {
          const ids = Array.isArray(args.filters?.id) ? args.filters.id : []
          return {
            data: ids.map((id) => ({
              id,
              currency_code: "try",
              summary: { accounting_total: ORDER_TOTAL },
              created_at: now.toISOString(),
              items: [{ id: `item_${id}` }],
            })),
          }
        }
        case "inventory_item_seller": {
          const seller = typeof args.filters?.seller_id === "string" ? args.filters.seller_id : ""
          return {
            data: [
              {
                seller_id: seller,
                inventory_item: {
                  id: `iitem_${seller}`,
                  sku: null,
                  title: `item of ${seller}`,
                  location_levels: [{ stocked_quantity: 1, reserved_quantity: 0 }],
                  variants: [{ product: { status: "published", thumbnail: null } }],
                },
              },
            ],
          }
        }
        default:
          return { data: [], metadata: { count: 7 } }
      }
    })
  )

  const listCommissionLines = jest.fn(({ item_id }: { item_id: string[] }) =>
    tracked("commission", () => item_id.map((id) => ({ item_id: id, amount: COMMISSION_PER_ORDER })))
  )

  let workflowRuns = 0
  jest.mocked(computeSellerAnalyticsWorkflow).mockImplementation(() => ({
    run: ({ input }: { input: WorkflowInput }) =>
      tracked(input.platformDailyStat ? "workflow:platform" : "workflow:batch", () => {
        workflowRuns += 1
        if (workflowRuns === failOnWorkflowRun) {
          throw new Error("workflow failed")
        }
        workflowInputs.push(input)
        return { result: undefined }
      }),
  }) as unknown as ReturnType<typeof computeSellerAnalyticsWorkflow>)

  const logger = { info: jest.fn(), error: jest.fn(), warn: jest.fn() }
  const services: Record<string, object> = {
    [ContainerRegistrationKeys.LOGGER]: logger,
    [ContainerRegistrationKeys.QUERY]: { graph },
    [MercurModules.COMMISSION]: { listCommissionLines },
    [SELLER_ANALYTICS_MODULE]: { listPlatformDailyStats: async () => [{ date: today }] },
  }
  const container = { resolve: (key: string) => services[key] } as unknown as MedusaContainer

  return { container, today, sellers, events, workflowInputs, logger, peak: () => peak }
}

describe("computeSellerAnalyticsJob", () => {
  it("reads and writes strictly one call at a time, seller batch by seller batch, then the platform day", async () => {
    const { container, today, sellers, events, workflowInputs, logger, peak } = setup()

    await computeSellerAnalyticsJob(container)

    expect(logger.error).not.toHaveBeenCalled()
    expect(peak()).toBe(1)

    const batches = workflowInputs.filter((input) => !input.platformDailyStat)
    expect(batches.map((input) => input.lowStock.sellerIds)).toEqual([
      sellers.slice(0, SELLER_BATCH_LIMIT),
      sellers.slice(SELLER_BATCH_LIMIT, SELLER_BATCH_LIMIT * 2),
      sellers.slice(SELLER_BATCH_LIMIT * 2),
    ])
    batches.forEach((input) => {
      expect(input.lowStock.items.map((item) => item.seller_id)).toEqual(input.lowStock.sellerIds)
    })
    expect(batches[0]?.sellerDailyStats[0]).toEqual(
      expect.objectContaining({
        seller_id: sellers[0],
        orders_count: ORDERS_PER_SELLER,
        gross_revenue: ORDERS_PER_SELLER * ORDER_TOTAL,
        net_earnings: ORDERS_PER_SELLER * (ORDER_TOTAL - COMMISSION_PER_ORDER),
      })
    )

    const platform = workflowInputs[workflowInputs.length - 1]?.platformDailyStat
    expect(platform).toEqual(
      expect.objectContaining({
        date: today,
        orders_count: SELLER_COUNT * ORDERS_PER_SELLER,
        gross_revenue: SELLER_COUNT * ORDERS_PER_SELLER * ORDER_TOTAL,
        commission_earnings: SELLER_COUNT * ORDERS_PER_SELLER * COMMISSION_PER_ORDER,
      })
    )

    const firstBatchEvents = events.slice(events.indexOf("graph:order_seller"), events.indexOf("workflow:batch") + 1)
    expect(firstBatchEvents).toEqual([
      "graph:order_seller",
      "graph:order",
      "graph:order",
      "commission",
      "commission",
      ...Array.from({ length: SELLER_BATCH_LIMIT }, () => "graph:inventory_item_seller"),
      "workflow:batch",
    ])
    expect(events.filter((event) => event.startsWith("workflow:"))).toEqual([
      "workflow:batch",
      "workflow:batch",
      "workflow:batch",
      "workflow:platform",
    ])
  })

  it("logs the first failure and starts nothing after it", async () => {
    const { container, events, logger } = setup(2)

    await computeSellerAnalyticsJob(container)

    expect(logger.error).toHaveBeenCalledTimes(1)
    expect(logger.error.mock.calls[0]?.[1]).toEqual(new Error("workflow failed"))
    expect(events.filter((event) => event.startsWith("workflow:"))).toEqual(["workflow:batch", "workflow:batch"])
    expect(events.filter((event) => event === "graph:order_seller")).toHaveLength(2)
  })
})
