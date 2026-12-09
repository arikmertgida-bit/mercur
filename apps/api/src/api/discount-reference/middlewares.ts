import type {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
  MiddlewareRoute,
} from "@medusajs/framework/http"
import { PromotionStatus } from "@medusajs/framework/utils"
import { getSellerId } from "@mercurjs/core/api/utils/seller-context"
import { planPriceListImport } from "@mercurjs/core/api/vendor/price-lists/price-list-import"
import { VendorImportPriceListPrices } from "@mercurjs/core/api/vendor/price-lists/validators"
import { z } from "zod"

import { assertDiscountHistory, VariantDiscountRequest } from "../../lib/discount-reference/check"
import { DiscountReferenceHistoryError } from "../../lib/discount-reference/errors"
import { sellerOwnedGaps } from "../../lib/discount-reference/ownership"
import {
  assertPriceListPricesHistory,
  isPublicSale,
  listPriceListPriceRefs,
  loadPriceListState,
  PriceListDiscountState,
  resolveQuery,
  rulesHaveAudience,
} from "../../lib/discount-reference/price-lists"
import {
  assertPromotionProductsHistory,
  isProductDiscount,
  loadCampaignWindow,
  loadPromotionStates,
  productIdsOf,
  PromotionDiscountState,
  PromotionRule,
  promotionDiscountRequests,
} from "../../lib/discount-reference/promotions"

// 10-day reference price rule (Ticari Reklam ve Haksız Ticari Uygulamalar
// Yönetmeliği, RG 01.07.2026/33297): a product discount may only start once
// the product has a tracked price on each of the ten days before it. These run
// after the core and Medusa route middlewares (same matcher, registered
// later), so the body is validated and the promotion, campaign or price list
// in the path is the caller's own.

type Middleware = (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => Promise<void>

type Surface = "vendor" | "admin"

const guard =
  (surface: Surface, check: (req: MedusaRequest) => Promise<void>): Middleware =>
  async (req, _res, next) => {
    try {
      await check(req)
      return next()
    } catch (error) {
      if (surface !== "vendor" || !(error instanceof DiscountReferenceHistoryError)) {
        return next(error)
      }
      try {
        const gaps = await sellerOwnedGaps(resolveQuery(req.scope), getSellerId(req), error.gaps)
        return next(gaps.length > 0 ? new DiscountReferenceHistoryError(gaps) : undefined)
      } catch (ownershipError) {
        return next(ownershipError)
      }
    }
  }

const DateBodySchema = z.coerce.date().nullish()

const RuleBodySchema = z.object({
  attribute: z.string(),
  operator: z.string(),
  values: z.union([z.string(), z.array(z.string())]),
})

function toRule(rule: z.infer<typeof RuleBodySchema>): PromotionRule {
  return {
    attribute: rule.attribute,
    operator: rule.operator,
    values: Array.isArray(rule.values) ? rule.values : [rule.values],
  }
}

const CreatePromotionBodySchema = z.object({
  type: z.string(),
  status: z.string().optional(),
  campaign_id: z.string().nullish(),
  campaign: z.object({ starts_at: DateBodySchema, ends_at: DateBodySchema }).nullish(),
  application_method: z.object({
    target_type: z.string(),
    currency_code: z.string().nullish(),
    target_rules: z.array(RuleBodySchema).optional(),
  }),
})

const checkPromotionCreate = async (req: MedusaRequest): Promise<void> => {
  const body = CreatePromotionBodySchema.safeParse(req.body)
  if (!body.success) {
    return
  }
  const { data } = body
  const campaign = data.campaign_id ? await loadCampaignWindow(resolveQuery(req.scope), data.campaign_id) : null
  const rules = (data.application_method.target_rules ?? []).map(toRule)
  const state: PromotionDiscountState = {
    campaign_id: data.campaign_id ?? null,
    type: data.type,
    status: data.status ?? PromotionStatus.DRAFT,
    target_type: data.application_method.target_type,
    currency_code: data.application_method.currency_code ?? null,
    target_rules: rules,
    campaign_starts_at: campaign?.starts_at ?? data.campaign?.starts_at ?? null,
    campaign_ends_at: campaign?.ends_at ?? data.campaign?.ends_at ?? null,
  }
  await assertPromotionProductsHistory(req.scope, state, productIdsOf(rules))
}

const UpdatePromotionBodySchema = z.object({
  type: z.string().optional(),
  status: z.string().optional(),
  campaign_id: z.string().nullish(),
  application_method: z
    .object({
      target_type: z.string().optional(),
      currency_code: z.string().nullish(),
    })
    .optional(),
})

// A running product discount is only checked again when the edit moves its
// start (another campaign) or its currency; any edit that turns a promotion
// into one is checked in full.
const checkPromotionUpdate = async (req: MedusaRequest): Promise<void> => {
  const body = UpdatePromotionBodySchema.safeParse(req.body)
  if (!body.success) {
    return
  }
  const { data } = body
  const query = resolveQuery(req.scope)
  const current = (await loadPromotionStates(query, [req.params.id])).get(req.params.id)
  if (!current) {
    return
  }

  const campaignChanged = data.campaign_id !== undefined && (data.campaign_id ?? null) !== current.campaign_id
  const campaign = campaignChanged && data.campaign_id ? await loadCampaignWindow(query, data.campaign_id) : null
  const next: PromotionDiscountState = {
    ...current,
    campaign_id: campaignChanged ? data.campaign_id ?? null : current.campaign_id,
    type: data.type ?? current.type,
    status: data.status ?? current.status,
    target_type: data.application_method?.target_type ?? current.target_type,
    currency_code:
      data.application_method?.currency_code === undefined
        ? current.currency_code
        : data.application_method.currency_code,
    campaign_starts_at: campaignChanged ? campaign?.starts_at ?? null : current.campaign_starts_at,
    campaign_ends_at: campaignChanged ? campaign?.ends_at ?? null : current.campaign_ends_at,
  }

  const now = new Date()
  const unchangedClaim =
    isProductDiscount(current, now) && !campaignChanged && next.currency_code === current.currency_code
  if (unchangedClaim) {
    return
  }
  await assertPromotionProductsHistory(req.scope, next, productIdsOf(next.target_rules), now)
}

const TargetRulesBatchBodySchema = z.object({
  create: z.array(RuleBodySchema).optional(),
  update: z
    .array(
      z.object({
        id: z.string(),
        attribute: z.string().optional(),
        operator: z.string().optional(),
        values: z.union([z.string(), z.array(z.string())]),
      })
    )
    .optional(),
  delete: z.array(z.string()).optional(),
})

// Only the products a batch adds are checked; those already in the
// promotion keep the start they had.
const checkTargetRulesBatch = async (req: MedusaRequest): Promise<void> => {
  const body = TargetRulesBatchBodySchema.safeParse(req.body)
  if (!body.success) {
    return
  }
  const { data } = body
  const current = (await loadPromotionStates(resolveQuery(req.scope), [req.params.id])).get(req.params.id)
  if (!current) {
    return
  }

  const deleted = new Set(data.delete ?? [])
  const updates = new Map((data.update ?? []).map((rule) => [rule.id, rule]))
  const finalRules: PromotionRule[] = [
    ...current.target_rules
      .filter((rule) => !rule.id || !deleted.has(rule.id))
      .map((rule) => {
        const update = rule.id ? updates.get(rule.id) : undefined
        return update
          ? {
              ...rule,
              attribute: update.attribute ?? rule.attribute,
              operator: update.operator ?? rule.operator,
              values: Array.isArray(update.values) ? update.values : [update.values],
            }
          : rule
      }),
    ...(data.create ?? []).map(toRule),
  ]

  const before = new Set(productIdsOf(current.target_rules))
  const added = productIdsOf(finalRules).filter((id) => !before.has(id))
  await assertPromotionProductsHistory(req.scope, { ...current, target_rules: finalRules }, added)
}

const UpdateCampaignBodySchema = z.object({
  starts_at: DateBodySchema,
  ends_at: DateBodySchema,
})

async function campaignPromotionRequests(
  req: MedusaRequest,
  promotionIds: readonly string[],
  window: { starts_at: Date | null; ends_at: Date | null }
): Promise<VariantDiscountRequest[]> {
  const query = resolveQuery(req.scope)
  const now = new Date()
  const states = await loadPromotionStates(query, promotionIds)
  const perPromotion = await Promise.all(
    [...states.values()].map((state) =>
      promotionDiscountRequests(
        query,
        { ...state, campaign_starts_at: window.starts_at, campaign_ends_at: window.ends_at },
        productIdsOf(state.target_rules),
        now
      )
    )
  )
  return perPromotion.flat()
}

// Moving a campaign's start moves the start of every discount in it.
const checkCampaignUpdate = async (req: MedusaRequest): Promise<void> => {
  const body = UpdateCampaignBodySchema.safeParse(req.body)
  if (!body.success || body.data.starts_at === undefined) {
    return
  }
  const window = await loadCampaignWindow(resolveQuery(req.scope), req.params.id)
  const startsAt = body.data.starts_at ?? null
  if (!window || (window.starts_at?.getTime() ?? null) === (startsAt?.getTime() ?? null)) {
    return
  }
  const endsAt = body.data.ends_at === undefined ? window.ends_at : body.data.ends_at ?? null
  await assertDiscountHistory(
    req.scope,
    await campaignPromotionRequests(req, window.promotion_ids, { starts_at: startsAt, ends_at: endsAt })
  )
}

const CampaignPromotionsBodySchema = z.object({
  add: z.array(z.string()).optional(),
  remove: z.array(z.string()).optional(),
})

const NO_CAMPAIGN_WINDOW = { starts_at: null, ends_at: null }

// Adding a promotion moves its start to the campaign's; taking it out leaves
// it running from today with no end, exactly like `campaign_id: null` on the
// promotion itself (checkPromotionUpdate), so both paths are checked alike.
const checkCampaignPromotions = async (req: MedusaRequest): Promise<void> => {
  const body = CampaignPromotionsBodySchema.safeParse(req.body)
  const add = body.success ? body.data.add ?? [] : []
  const remove = body.success ? body.data.remove ?? [] : []
  if (add.length === 0 && remove.length === 0) {
    return
  }
  const window = await loadCampaignWindow(resolveQuery(req.scope), req.params.id)
  if (!window) {
    return
  }
  const removable = remove.filter((id) => window.promotion_ids.includes(id))
  const [added, removed] = await Promise.all([
    add.length ? campaignPromotionRequests(req, add, window) : Promise.resolve([]),
    removable.length
      ? campaignPromotionRequests(req, removable, NO_CAMPAIGN_WINDOW)
      : Promise.resolve([]),
  ])
  await assertDiscountHistory(req.scope, [...added, ...removed])
}

const RulesBodySchema = z.record(z.string(), z.union([z.array(z.string()), z.string()]).nullish())

const PriceRefBodySchema = z.object({ variant_id: z.string(), currency_code: z.string() })

const CreatePriceListBodySchema = z.object({
  type: z.string().optional(),
  status: z.string().optional(),
  starts_at: DateBodySchema,
  ends_at: DateBodySchema,
  rules: RulesBodySchema.optional(),
  prices: z.array(PriceRefBodySchema).optional(),
})

// Medusa's price list defaults: a sale, in draft.
const checkPriceListCreate = async (req: MedusaRequest): Promise<void> => {
  const body = CreatePriceListBodySchema.safeParse(req.body)
  if (!body.success) {
    return
  }
  const { data } = body
  const state: PriceListDiscountState = {
    type: data.type ?? "sale",
    status: data.status ?? "draft",
    starts_at: data.starts_at ?? null,
    ends_at: data.ends_at ?? null,
    has_audience: rulesHaveAudience(data.rules),
  }
  await assertPriceListPricesHistory(req.scope, state, data.prices ?? [])
}

const UpdatePriceListBodySchema = z.object({
  type: z.string().optional(),
  status: z.string().optional(),
  starts_at: DateBodySchema,
  ends_at: DateBodySchema,
  rules: RulesBodySchema.optional(),
})

// Every price of the list is checked when the edit turns it into a public
// sale or moves the start of one.
const checkPriceListUpdate = async (req: MedusaRequest): Promise<void> => {
  const body = UpdatePriceListBodySchema.safeParse(req.body)
  if (!body.success) {
    return
  }
  const { data } = body
  const query = resolveQuery(req.scope)
  const current = await loadPriceListState(query, req.params.id)
  if (!current) {
    return
  }
  const next: PriceListDiscountState = {
    type: data.type ?? current.type,
    status: data.status ?? current.status,
    starts_at: data.starts_at === undefined ? current.starts_at : data.starts_at ?? null,
    ends_at: data.ends_at === undefined ? current.ends_at : data.ends_at ?? null,
    has_audience: data.rules === undefined ? current.has_audience : rulesHaveAudience(data.rules),
  }
  const now = new Date()
  const startMoved = (next.starts_at?.getTime() ?? null) !== (current.starts_at?.getTime() ?? null)
  if (isPublicSale(current, now) && !startMoved) {
    return
  }
  await assertPriceListPricesHistory(req.scope, next, await listPriceListPriceRefs(query, req.params.id), now)
}

const PricesBatchBodySchema = z.object({ create: z.array(PriceRefBodySchema).optional() })

const checkPriceListPricesBatch = async (req: MedusaRequest): Promise<void> => {
  const body = PricesBatchBodySchema.safeParse(req.body)
  const create = body.success ? body.data.create ?? [] : []
  if (create.length === 0) {
    return
  }
  const state = await loadPriceListState(resolveQuery(req.scope), req.params.id)
  if (state) {
    await assertPriceListPricesHistory(req.scope, state, create)
  }
}

// The CSV save: the same plan the route writes, so the same new prices. A
// dry run writes nothing; a file with row errors is answered by the route.
const checkPriceListImport = async (req: MedusaRequest): Promise<void> => {
  const body = VendorImportPriceListPrices.safeParse(req.body)
  if (!body.success || body.data.dry_run) {
    return
  }
  const plan = await planPriceListImport(req.scope, {
    sellerId: getSellerId(req),
    priceListId: req.params.id,
    rows: body.data.rows,
  })
  if (plan.response.summary.error > 0 || plan.create.length === 0) {
    return
  }
  const state = await loadPriceListState(resolveQuery(req.scope), req.params.id)
  if (state) {
    await assertPriceListPricesHistory(req.scope, state, plan.create)
  }
}

function forBoth(matcher: string, check: (req: MedusaRequest) => Promise<void>): MiddlewareRoute[] {
  return (["vendor", "admin"] as const).map((surface) => ({
    method: ["POST"],
    matcher: `/${surface}${matcher}`,
    middlewares: [guard(surface, check)],
  }))
}

export const discountReferenceMiddlewares: MiddlewareRoute[] = [
  ...forBoth("/promotions", checkPromotionCreate),
  ...forBoth("/promotions/:id", checkPromotionUpdate),
  ...forBoth("/promotions/:id/target-rules/batch", checkTargetRulesBatch),
  ...forBoth("/campaigns/:id", checkCampaignUpdate),
  ...forBoth("/campaigns/:id/promotions", checkCampaignPromotions),
  ...forBoth("/price-lists", checkPriceListCreate),
  ...forBoth("/price-lists/:id", checkPriceListUpdate),
  ...forBoth("/price-lists/:id/prices/batch", checkPriceListPricesBatch),
  {
    method: ["POST"],
    matcher: "/vendor/price-lists/:id/prices/import",
    middlewares: [guard("vendor", checkPriceListImport)],
  },
]
