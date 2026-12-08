import type { Query } from "@medusajs/framework"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, PriceListStatus, PriceListType } from "@medusajs/framework/utils"
import { z } from "zod"
import { parseRows } from "./graph-schemas"
import { REFERENCE_PRICE_WINDOW_DAYS, VARIANT_PRICE_HISTORY_MODULE } from "../modules/variant-price-history"
import VariantPriceHistoryService from "../modules/variant-price-history/service"

export type SnapshotRecord = {
  variant_id: string
  amount: number | string
  captured_date: string
}

export type SnapshotReader = {
  listVariantPriceSnapshots(filters: {
    variant_id: string[]
    currency_code: string
    captured_date: { $gte: string }
  }): Promise<readonly SnapshotRecord[]>
}

export type ReferencePriceEntry = {
  amount: number
  has_full_history: boolean
}

const SnapshotRowSchema = z.object({
  variant_id: z.string(),
  // Postgres `numeric` columns come back from MikroORM as strings (precision
  // safety, not a JS number) — coerce, or every row silently fails Zod
  // validation and gets dropped by parseRows.
  amount: z.coerce.number(),
  captured_date: z.string(),
})

const DateLikeSchema = z.union([z.string(), z.date()])

const VariantPriceSetRowSchema = z.object({
  id: z.string(),
  price_set: z.object({ id: z.string() }).nullable().optional(),
})

// Medusa's `price_set.prices` relation leaves price list prices out; they are
// only reachable from the price side.
const ListPriceRowSchema = z.object({
  price_set_id: z.string(),
  created_at: DateLikeSchema,
  price_list: z
    .object({
      type: z.string(),
      status: z.string(),
      starts_at: DateLikeSchema.nullable().optional(),
      ends_at: DateLikeSchema.nullable().optional(),
      created_at: DateLikeSchema,
    })
    .nullable()
    .optional(),
})

// en-CA formats as YYYY-MM-DD — the exact calendar-date string this module
// stores and compares against (Europe/Istanbul, so the daily snapshot job's
// "today" always matches what a Turkish customer/regulator would call today).
export function getIstanbulDateString(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date)
}

function shiftDateString(date: string, days: number): string {
  const result = new Date(`${date}T00:00:00.000Z`)
  result.setUTCDate(result.getUTCDate() + days)
  return result.toISOString().slice(0, 10)
}

function toTime(value: string | Date): number {
  return new Date(value).getTime()
}

type DiscountAnchor = {
  startsAt: string
  // A price list sale is inside the daily snapshots (they record the
  // calculated price), a promotion is not: only the promotion's own days may
  // still lower the floor.
  snapshotsIncludeDiscount: boolean
}

type ReferenceWindow = {
  // Days whose prices form the floor.
  from: string
  to: string
  // Days that must all be tracked before a "was" price may be shown.
  historyFrom: string
  historyTo: string
}

// The law's window is the ten days before the discount began, counted in
// Istanbul calendar days; the start day's own midnight snapshot is left out
// so a discount starting at 00:00 can never price its own reference.
function historyDaysBefore(startDay: string): { historyFrom: string; historyTo: string } {
  return {
    historyFrom: shiftDateString(startDay, -REFERENCE_PRICE_WINDOW_DAYS),
    historyTo: shiftDateString(startDay, -1),
  }
}

function windowFor(anchor: DiscountAnchor | undefined, now: Date): ReferenceWindow {
  const today = getIstanbulDateString(now)
  if (!anchor || toTime(anchor.startsAt) > now.getTime()) {
    const from = shiftDateString(today, -REFERENCE_PRICE_WINDOW_DAYS)
    return { from, to: today, historyFrom: from, historyTo: today }
  }

  const { historyFrom, historyTo } = historyDaysBefore(getIstanbulDateString(new Date(anchor.startsAt)))
  return {
    from: historyFrom,
    to: anchor.snapshotsIncludeDiscount ? historyTo : today,
    historyFrom,
    historyTo,
  }
}

function anchorFor(
  promotionStartsAt: string | undefined,
  priceListStartsAt: string | undefined
): DiscountAnchor | undefined {
  if (priceListStartsAt) {
    return { startsAt: priceListStartsAt, snapshotsIncludeDiscount: true }
  }
  if (promotionStartsAt) {
    return { startsAt: promotionStartsAt, snapshotsIncludeDiscount: false }
  }
  return undefined
}

export type DiscountHistoryAssessment = {
  missing_days: number
  earliest_start_date: string
}

// The earliest day a discount may start for one variant, and how many of the
// ten days before the requested start were never tracked. The same days
// `has_full_history` counts on the storefront: a discount that passes here
// shows its "was" price there. Days from today on are not tracked yet and are
// left to the daily job; a start in the past counts from today, the day the
// discount actually begins.
export function assessDiscountHistory(
  trackedDates: ReadonlySet<string>,
  startsAt: Date,
  now: Date
): DiscountHistoryAssessment {
  const today = getIstanbulDateString(now)
  const requestedDay = getIstanbulDateString(startsAt)
  const startDay = requestedDay > today ? requestedDay : today

  const { historyFrom, historyTo } = historyDaysBefore(startDay)
  let missingDays = 0
  for (let day = historyFrom; day <= historyTo && day < today; day = shiftDateString(day, 1)) {
    if (!trackedDates.has(day)) {
      missingDays += 1
    }
  }

  let lastGap: string | undefined
  for (let day = shiftDateString(today, -REFERENCE_PRICE_WINDOW_DAYS); day < today; day = shiftDateString(day, 1)) {
    if (!trackedDates.has(day)) {
      lastGap = day
    }
  }

  return {
    missing_days: missingDays,
    earliest_start_date: lastGap ? shiftDateString(lastGap, REFERENCE_PRICE_WINDOW_DAYS + 1) : today,
  }
}

// Tracked days per variant for one currency, from `fromDate` on.
export async function loadTrackedSnapshotDates(
  service: SnapshotReader,
  variantIds: string[],
  currencyCode: string,
  fromDate: string
): Promise<Map<string, Set<string>>> {
  const result = new Map<string, Set<string>>()
  if (variantIds.length === 0) {
    return result
  }
  const rows = await service.listVariantPriceSnapshots({
    variant_id: variantIds,
    currency_code: currencyCode,
    captured_date: { $gte: fromDate },
  })
  for (const row of parseRows(SnapshotRowSchema, rows)) {
    const dates = result.get(row.variant_id) ?? new Set<string>()
    dates.add(row.captured_date)
    result.set(row.variant_id, dates)
  }
  return result
}

export function istanbulDaysBefore(now: Date, days: number): string {
  return shiftDateString(getIstanbulDateString(now), -days)
}

// Reduces the tracked snapshots per variant to a floor in application code
// (Math.min over the listed rows) — never a database-side MIN/GROUP BY, per
// the "no raw SQL in business logic" rule (README §II).
//
// Without a running discount the floor is the last ten days. With one, it is
// the ten Istanbul days before the discount began; a promotion's own days
// can still pull it down (a mid-campaign cut), never up. `has_full_history`
// only counts the days before the discount, so a product listed shortly
// before a campaign never earns a "was" price by the campaign running long.
export async function loadReferencePrices(
  service: SnapshotReader,
  variantIds: string[],
  currencyCode: string,
  promotionStartByVariantId: ReadonlyMap<string, string> = new Map(),
  priceListStartByVariantId: ReadonlyMap<string, string> = new Map()
): Promise<Map<string, ReferencePriceEntry>> {
  const result = new Map<string, ReferencePriceEntry>()
  if (variantIds.length === 0) {
    return result
  }

  const now = new Date()
  const windowByVariantId = new Map(
    variantIds.map(
      (id) =>
        [
          id,
          windowFor(anchorFor(promotionStartByVariantId.get(id), priceListStartByVariantId.get(id)), now),
        ] as const
    )
  )
  const earliestFrom = [...windowByVariantId.values()].reduce(
    (min, window) => (window.from < min ? window.from : min),
    getIstanbulDateString(now)
  )

  const rows = await service.listVariantPriceSnapshots({
    variant_id: variantIds,
    currency_code: currencyCode,
    captured_date: { $gte: earliestFrom },
  })

  const byVariant = new Map<string, { amounts: number[]; historyDates: Set<string> }>()
  for (const row of parseRows(SnapshotRowSchema, rows)) {
    const window = windowByVariantId.get(row.variant_id)
    if (!window || row.captured_date < window.from || row.captured_date > window.to) {
      continue
    }
    const entry = byVariant.get(row.variant_id) ?? { amounts: [], historyDates: new Set<string>() }
    entry.amounts.push(row.amount)
    if (row.captured_date >= window.historyFrom && row.captured_date <= window.historyTo) {
      entry.historyDates.add(row.captured_date)
    }
    byVariant.set(row.variant_id, entry)
  }

  for (const [variantId, entry] of byVariant) {
    result.set(variantId, {
      amount: Math.min(...entry.amounts),
      has_full_history: entry.historyDates.size >= REFERENCE_PRICE_WINDOW_DAYS,
    })
  }

  return result
}

// When each variant's running price list sale began for this currency: the
// later of the list's start (its creation when it has none) and the moment
// the variant's price joined the list, so a variant added to a long-running
// sale is measured against the ten days before it joined. With several
// running sales the latest start wins — its window holds the earlier sale's
// prices, so the floor can only come out lower.
export async function loadSalePriceListStarts(
  query: Query,
  variantIds: string[],
  currencyCode: string,
  now: Date = new Date()
): Promise<Map<string, string>> {
  const result = new Map<string, string>()
  if (variantIds.length === 0) {
    return result
  }

  const { data: variantRows } = await query.graph({
    entity: "product_variant",
    fields: ["id", "price_set.id"],
    filters: { id: variantIds },
  })
  const variantIdsByPriceSetId = new Map<string, string[]>()
  for (const variant of parseRows(VariantPriceSetRowSchema, variantRows)) {
    const priceSetId = variant.price_set?.id
    if (priceSetId) {
      variantIdsByPriceSetId.set(priceSetId, [...(variantIdsByPriceSetId.get(priceSetId) ?? []), variant.id])
    }
  }
  if (variantIdsByPriceSetId.size === 0) {
    return result
  }

  const { data: priceRows } = await query.graph({
    entity: "price",
    fields: [
      "price_set_id",
      "created_at",
      "price_list.type",
      "price_list.status",
      "price_list.starts_at",
      "price_list.ends_at",
      "price_list.created_at",
    ],
    filters: { price_set_id: [...variantIdsByPriceSetId.keys()], currency_code: currencyCode },
  })

  const nowTime = now.getTime()
  for (const price of parseRows(ListPriceRowSchema, priceRows)) {
    const list = price.price_list
    if (
      !list ||
      list.type !== PriceListType.SALE ||
      list.status !== PriceListStatus.ACTIVE ||
      (list.starts_at && toTime(list.starts_at) > nowTime) ||
      (list.ends_at && toTime(list.ends_at) <= nowTime)
    ) {
      continue
    }
    const startTime = Math.max(toTime(list.starts_at ?? list.created_at), toTime(price.created_at))
    for (const variantId of variantIdsByPriceSetId.get(price.price_set_id) ?? []) {
      const current = result.get(variantId)
      if (!current || startTime > toTime(current)) {
        result.set(variantId, new Date(startTime).toISOString())
      }
    }
  }

  return result
}

// The one entry point the storefront routes use: promotion starts come from
// the caller (it already matched the promotions), sale starts are looked up
// here.
export async function loadStorefrontReferencePrices(
  container: MedusaContainer,
  variantIds: string[],
  currencyCode: string,
  promotionStartByVariantId: ReadonlyMap<string, string> = new Map()
): Promise<Map<string, ReferencePriceEntry>> {
  const query = container.resolve<Query>(ContainerRegistrationKeys.QUERY)
  const service = container.resolve<VariantPriceHistoryService>(VARIANT_PRICE_HISTORY_MODULE)
  const priceListStartByVariantId = await loadSalePriceListStarts(query, variantIds, currencyCode)
  return loadReferencePrices(
    service,
    variantIds,
    currencyCode,
    promotionStartByVariantId,
    priceListStartByVariantId
  )
}
