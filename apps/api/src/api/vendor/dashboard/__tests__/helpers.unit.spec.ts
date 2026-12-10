import type { Query } from "@medusajs/framework"
import type { CommissionLineDTO } from "@mercurjs/types"

import { CommissionLineReader, resolveLiveTodayEarnings } from "../helpers"

type OrderGraphArgs = { entity: string; filters: { id: string[] } }

const ORDER_COUNT = 450
const ORDER_TOTAL = 12.35
const COMMISSION = 1.15

const nextMacrotask = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

const setup = (failOnOrderQuery?: number) => {
  const now = new Date()
  const orderIds = Array.from({ length: ORDER_COUNT }, (_, index) => `ord_${String(index).padStart(4, "0")}`)
  const askedOrderIds: string[] = []
  const askedItemIds: string[] = []
  let inFlight = 0
  let peak = 0
  let orderQueries = 0

  const tracked = async <T>(work: () => T): Promise<T> => {
    inFlight += 1
    peak = Math.max(peak, inFlight)
    await nextMacrotask()
    inFlight -= 1
    return work()
  }

  const graph = jest.fn((args: OrderGraphArgs) =>
    tracked(() => {
      orderQueries += 1
      if (orderQueries === failOnOrderQuery) {
        throw new Error("order query failed")
      }
      askedOrderIds.push(...args.filters.id)
      return {
        data: args.filters.id.map((id) => ({
          id,
          currency_code: "try",
          summary: { accounting_total: ORDER_TOTAL },
          created_at: now.toISOString(),
          items: [{ id: `item_${id}` }, { id: `item2_${id}` }],
        })),
      }
    })
  )

  const commissionService: CommissionLineReader = {
    listCommissionLines: ({ item_id }) =>
      tracked(() => {
        askedItemIds.push(...item_id)
        return item_id
          .filter((id) => id.startsWith("item_"))
          .map((id) => ({ item_id: id, amount: COMMISSION }) as unknown as CommissionLineDTO)
      }),
  }

  return {
    now,
    orderIds,
    query: { graph } as unknown as Query,
    commissionService,
    askedOrderIds,
    askedItemIds,
    peak: () => peak,
  }
}

describe("resolveLiveTodayEarnings", () => {
  it("adds up every order and its commission once, whatever order the batched reads finish in", async () => {
    const { now, orderIds, query, commissionService, askedOrderIds, askedItemIds, peak } = setup()

    const earnings = await resolveLiveTodayEarnings(query, orderIds, now, commissionService)

    const gross = Math.round(ORDER_COUNT * ORDER_TOTAL * 100) / 100
    const commission = orderIds.reduce((sum) => sum + COMMISSION, 0)
    expect(earnings).toEqual({
      orders_count: ORDER_COUNT,
      gross_revenue: gross,
      net_earnings: Math.round((orderIds.reduce((sum) => sum + ORDER_TOTAL, 0) - commission) * 100) / 100,
    })
    expect([...askedOrderIds].sort()).toEqual(orderIds)
    expect(askedItemIds).toHaveLength(ORDER_COUNT * 2)
    expect(new Set(askedItemIds).size).toBe(ORDER_COUNT * 2)
    expect(peak()).toBeGreaterThan(1)
    expect(peak()).toBeLessThanOrEqual(4)
  })

  it("rejects with the read's own error", async () => {
    const { now, orderIds, query, commissionService } = setup(2)

    await expect(resolveLiveTodayEarnings(query, orderIds, now, commissionService)).rejects.toThrow(
      "order query failed"
    )
  })

  it("does not read anything for a seller without orders", async () => {
    const { now, query, commissionService } = setup()

    await expect(resolveLiveTodayEarnings(query, [], now, commissionService)).resolves.toEqual({
      orders_count: 0,
      gross_revenue: 0,
      net_earnings: 0,
    })
    expect(jest.mocked(query.graph)).not.toHaveBeenCalled()
  })
})
