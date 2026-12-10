import type { Query } from "@medusajs/framework"
import { ICacheService, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, QueryContext } from "@medusajs/framework/utils"
import { isSellerVisible, SellerClosureFields } from "@mercurjs/core/api/utils/sellers"
import { z } from "zod"

import { parseRows } from "../lib/graph-schemas"
import { forEachInSequence, STEP, StepOutcome, walkKeysetPages } from "@mercurjs/core/utils/sequential"
import { getIstanbulDateString } from "../lib/reference-price"
import { listOneRegionPerCurrency, ResolvedRegion } from "../lib/resolve-region"
import { VARIANT_PRICE_HISTORY_MODULE } from "../modules/variant-price-history"
import VariantPriceHistoryService from "../modules/variant-price-history/service"
import { CreateVariantPriceSnapshotInput } from "../workflows/steps/create-variant-price-snapshots"
import { snapshotVariantPricesWorkflow } from "../workflows/snapshot-variant-prices"

// Ticaret Bakanlığı'nın "indirime esas alınacak fiyat, indirimden önceki son
// 10 gün içinde uygulanan en düşük fiyat olacak" kuralı için taban veri
// toplama işi. Fiyat en az 3 farklı yerden değişebildiğinden (varyant
// fiyatı, Fiyat Listesi, satıcı promosyonları) her yazma noktasını
// hook'lamak yerine, o günün gerçekte sunulan (aktif kampanya/indirim
// sonrası) fiyatını her varyant için tek satır olarak günlük kaydeder —
// hangi ekrandan değiştiğine bakılmaksızın hepsini otomatik yakalar.
//
// Her saat başı çalışır: BullMQ kaçırılan cron'u sonradan koşmaz ve Medusa
// v2'de uygulama düzeyinde açılış kancası yoktur. Backend 00:00 İstanbul'da
// kapalıysa (uyku, yeniden kurulum, gece dağıtımı) o günün kaydı açıldıktan
// sonraki ilk saat başında, günün o anki fiyatıyla alınır. Aynı gün ikinci
// kez yazılmaz (selectVariantsWithoutSnapshot + benzersiz indeks); geçmiş
// günler hiç doldurulmaz, çünkü o günlerin fiyatı bilinmez.
//
// Gün eksiksiz kaydedilince Redis'e o günün işareti konur; günün kalan saat
// başları yalnız bu işareti okuyup çıkar, kataloğu yeniden taramaz. İş yarıda
// kalırsa işaret konmaz ve sonraki saat kalanları tamamlar. İşaret
// okunamazsa (Redis yok) tarama yine yapılır; aynı gün iki kez yazılamaz.
const JOB_NAME = "snapshot-variant-prices"
export const CRON_SCHEDULE = "0 * * * *" // 21:00 UTC = 00:00 Europe/Istanbul dahil her saat başı
const BATCH_LIMIT = 200
export const SNAPSHOT_PAGE_SIZE = BATCH_LIMIT
// cache-redis drops a key after 30 s when set() gets no TTL.
export const SNAPSHOT_DONE_TTL_SECONDS = 2 * 24 * 60 * 60

export const snapshotDoneCacheKey = (capturedDate: string): string =>
  `${JOB_NAME}:done:${capturedDate}`

const SnapshotEligibilityRowSchema = z.object({
  id: z.string(),
  variants: z
    .array(z.object({ id: z.string() }))
    .nullable()
    .default([]),
  sellers: z
    .array(
      z.object({
        id: z.string(),
        status: z.string(),
        closed_from: z.union([z.string(), z.date()]).nullable().optional(),
        closed_to: z.union([z.string(), z.date()]).nullable().optional(),
      })
    )
    .nullable()
    .default([]),
})

const VariantCalculatedPriceRowSchema = z.object({
  id: z.string(),
  calculated_price: z
    .object({
      calculated_amount: z.number().nullable().optional(),
      calculated_amount_with_tax: z.number().nullable().optional(),
    })
    .nullable()
    .optional(),
})

const ExistingSnapshotRowSchema = z.object({
  variant_id: z.string(),
})

export type EligibleVariant = {
  variantId: string
  sellerId: string
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size))
  }
  return chunks
}

type SnapshotEligibilityRow = z.infer<typeof SnapshotEligibilityRowSchema>

// Keyset page (id > afterId, by id): an offset would make every later page of a
// large catalogue slower than the one before it.
export async function loadPublishedProductPage(
  query: Query,
  afterId: string | null
): Promise<SnapshotEligibilityRow[]> {
  const { data: rows } = await query.graph({
    entity: "product",
    fields: [
      "id",
      "variants.id",
      "sellers.id",
      "sellers.status",
      "sellers.closed_from",
      "sellers.closed_to",
    ],
    filters: afterId === null
      ? { status: "published" }
      : { status: "published", id: { $gt: afterId } },
    pagination: { take: SNAPSHOT_PAGE_SIZE, order: { id: "ASC" } },
  })

  return parseRows(SnapshotEligibilityRowSchema, rows)
}

export function selectEligibleVariants(
  products: SnapshotEligibilityRow[],
  now: Date
): EligibleVariant[] {
  return products.flatMap((product) => {
    const seller = (product.sellers ?? [])[0]
    if (!seller) {
      return []
    }
    const sellerClosure: SellerClosureFields = {
      status: seller.status,
      closed_from: seller.closed_from ?? null,
      closed_to: seller.closed_to ?? null,
    }
    if (!isSellerVisible(sellerClosure, now)) {
      return []
    }
    return (product.variants ?? []).map((variant) => ({
      variantId: variant.id,
      sellerId: seller.id,
    }))
  })
}

async function loadCalculatedPrices(
  query: Query,
  variantIds: string[],
  regionId: string,
  currencyCode: string
): Promise<Map<string, number>> {
  const prices = new Map<string, number>()

  await forEachInSequence(chunk(variantIds, BATCH_LIMIT), async (variantIdChunk): Promise<StepOutcome> => {
    const { data: rows } = await query.graph({
      entity: "product_variant",
      fields: ["id", "calculated_price.*"],
      filters: { id: variantIdChunk },
      context: {
        calculated_price: QueryContext({
          currency_code: currencyCode,
          region_id: regionId,
        }),
      },
    })

    for (const row of parseRows(VariantCalculatedPriceRowSchema, rows)) {
      const amount =
        row.calculated_price?.calculated_amount_with_tax ??
        row.calculated_price?.calculated_amount

      if (typeof amount === "number") {
        prices.set(row.id, amount)
      }
    }
    return STEP.continue
  })

  return prices
}

async function loadAlreadySnapshottedVariantIds(
  service: VariantPriceHistoryService,
  variantIds: string[],
  currencyCode: string,
  capturedDate: string
): Promise<Set<string>> {
  const already = new Set<string>()

  await forEachInSequence(chunk(variantIds, BATCH_LIMIT), async (variantIdChunk): Promise<StepOutcome> => {
    const rows = await service.listVariantPriceSnapshots({
      variant_id: variantIdChunk,
      currency_code: currencyCode,
      captured_date: capturedDate,
    })
    for (const row of parseRows(ExistingSnapshotRowSchema, rows)) {
      already.add(row.variant_id)
    }
    return STEP.continue
  })

  return already
}

// A variant already recorded for the day is never written again: a run that
// repeats within the same Istanbul day (catch-up after a restart, or the next
// hourly tick) only fills the variants still missing.
export function selectVariantsWithoutSnapshot(
  eligibleVariants: EligibleVariant[],
  alreadySnapshotted: Set<string>
): EligibleVariant[] {
  return eligibleVariants.filter(
    (variant) => !alreadySnapshotted.has(variant.variantId)
  )
}

// Only the price the storefront actually offers today is recorded; a variant
// with no resolvable price gets no row (never a guessed or copied amount).
export function buildSnapshotsForDay(
  pending: EligibleVariant[],
  calculatedPrices: Map<string, number>,
  currencyCode: string,
  capturedDate: string
): CreateVariantPriceSnapshotInput[] {
  return pending.flatMap((variant) => {
    const amount = calculatedPrices.get(variant.variantId)
    if (amount === undefined) {
      return []
    }
    return [
      {
        variant_id: variant.variantId,
        seller_id: variant.sellerId,
        currency_code: currencyCode,
        amount,
        captured_date: capturedDate,
      },
    ]
  })
}

type RegionDayTotals = {
  eligible: number
  existing: number
  recorded: number
}

async function snapshotRegionPage(
  container: MedusaContainer,
  region: ResolvedRegion,
  eligibleVariants: EligibleVariant[],
  capturedDate: string
): Promise<RegionDayTotals> {
  const query = container.resolve<Query>(ContainerRegistrationKeys.QUERY)
  const variantPriceHistoryService = container.resolve<VariantPriceHistoryService>(
    VARIANT_PRICE_HISTORY_MODULE
  )
  const currency = region.currency_code

  const alreadySnapshotted = await loadAlreadySnapshottedVariantIds(
    variantPriceHistoryService,
    eligibleVariants.map((variant) => variant.variantId),
    currency,
    capturedDate
  )

  const pending = selectVariantsWithoutSnapshot(eligibleVariants, alreadySnapshotted)
  const totals: RegionDayTotals = {
    eligible: eligibleVariants.length,
    existing: eligibleVariants.length - pending.length,
    recorded: 0,
  }
  if (pending.length === 0) {
    return totals
  }

  const calculatedPrices = await loadCalculatedPrices(
    query,
    pending.map((variant) => variant.variantId),
    region.id,
    currency
  )

  const snapshots = buildSnapshotsForDay(pending, calculatedPrices, currency, capturedDate)

  await forEachInSequence(chunk(snapshots, BATCH_LIMIT), async (snapshotChunk): Promise<StepOutcome> => {
    await snapshotVariantPricesWorkflow(container).run({
      input: { snapshots: snapshotChunk },
    })
    return STEP.continue
  })

  totals.recorded = snapshots.length
  return totals
}

function logRegionDay(
  logger: { info: (message: string) => void },
  currency: string,
  totals: RegionDayTotals,
  capturedDate: string
): void {
  if (totals.recorded === 0 && totals.existing === totals.eligible) {
    logger.info(`[${JOB_NAME}] ${currency}: all ${totals.eligible} variants already snapshotted for ${capturedDate}`)
    return
  }
  if (totals.recorded === 0) {
    logger.info(`[${JOB_NAME}] ${currency}: no priced variants to snapshot for ${capturedDate}`)
    return
  }
  logger.info(
    `[${JOB_NAME}] ${currency}: recorded ${totals.recorded} price snapshots for ${capturedDate} (${totals.existing} already existed)`
  )
}

export default async function snapshotVariantPricesJob(
  container: MedusaContainer
): Promise<void> {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve<Query>(ContainerRegistrationKeys.QUERY)
  const cache = container.resolve<ICacheService>(Modules.CACHE)

  const now = new Date()
  const capturedDate = getIstanbulDateString(now)
  const doneKey = snapshotDoneCacheKey(capturedDate)

  let alreadyDone: boolean | null = null
  try {
    alreadyDone = await cache.get<boolean>(doneKey)
  } catch (error) {
    logger.warn(`[${JOB_NAME}] could not read the day marker, scanning anyway: ${String(error)}`)
  }
  if (alreadyDone) {
    logger.info(`[${JOB_NAME}] ${capturedDate} already recorded, catalogue not scanned`)
    return
  }

  try {
    const regions = await listOneRegionPerCurrency(query)
    if (regions.length === 0) {
      logger.error(`[${JOB_NAME}] no region found — skipping run`)
      return
    }

    const totalsByCurrency = new Map<string, RegionDayTotals>(
      regions.map((region) => [region.currency_code, { eligible: 0, existing: 0, recorded: 0 }])
    )

    await walkKeysetPages(
      SNAPSHOT_PAGE_SIZE,
      (afterId) => loadPublishedProductPage(query, afterId),
      async (products): Promise<StepOutcome> => {
        const eligibleVariants = selectEligibleVariants(products, now)
        if (eligibleVariants.length === 0) {
          return STEP.continue
        }
        await forEachInSequence(regions, async (region): Promise<StepOutcome> => {
          const page = await snapshotRegionPage(container, region, eligibleVariants, capturedDate)
          const totals = totalsByCurrency.get(region.currency_code)
          if (totals) {
            totals.eligible += page.eligible
            totals.existing += page.existing
            totals.recorded += page.recorded
          }
          return STEP.continue
        })
        return STEP.continue
      }
    )

    const anyEligible = [...totalsByCurrency.values()].some((totals) => totals.eligible > 0)
    if (!anyEligible) {
      logger.info(`[${JOB_NAME}] no eligible variants found`)
    } else {
      totalsByCurrency.forEach((totals, currency) =>
        logRegionDay(logger, currency, totals, capturedDate)
      )
    }

    try {
      await cache.set(doneKey, true, SNAPSHOT_DONE_TTL_SECONDS)
    } catch (error) {
      logger.warn(`[${JOB_NAME}] could not write the day marker: ${String(error)}`)
    }
  } catch (error) {
    logger.error(
      `[${JOB_NAME}] failed:`,
      error instanceof Error ? error : new Error(String(error))
    )
  }
}

export const config = {
  name: JOB_NAME,
  schedule: CRON_SCHEDULE,
}
