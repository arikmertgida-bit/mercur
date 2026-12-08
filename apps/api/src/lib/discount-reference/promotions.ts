import type { Query } from "@medusajs/framework"
import type { MedusaContainer } from "@medusajs/framework/types"
import {
  ApplicationMethodTargetType,
  ContainerRegistrationKeys,
  PromotionStatus,
  PromotionType,
} from "@medusajs/framework/utils"
import { z } from "zod"

import { parseFirstRow, parseRows } from "../graph-schemas"
import { assertDiscountHistory, listProductVariantIds, VariantDiscountRequest } from "./check"

// The product rule the panels write when products are picked one by one.
// Category, collection, type and tag rules are left to the storefront, which
// shows no "was" price for a product without the history (user decision
// 2026-12-08).
const PRODUCT_RULE_ATTRIBUTE = "items.product.id"
const PRODUCT_PICK_OPERATORS: ReadonlySet<string> = new Set(["in", "eq"])

const DateLikeSchema = z.union([z.string(), z.date()])

export type PromotionRule = {
  id?: string
  attribute: string
  operator: string
  values: string[]
}

export type PromotionDiscountState = {
  campaign_id: string | null
  type: string
  status: string
  target_type: string
  currency_code: string | null
  target_rules: PromotionRule[]
  campaign_starts_at: Date | null
  campaign_ends_at: Date | null
}

const StoredRuleSchema = z.object({
  id: z.string(),
  attribute: z.string(),
  operator: z.string(),
  values: z.array(z.object({ value: z.string() })).nullable().optional(),
})

const StoredPromotionSchema = z.object({
  id: z.string(),
  type: z.string(),
  status: z.string(),
  campaign_id: z.string().nullable().optional(),
  campaign: z
    .object({
      starts_at: DateLikeSchema.nullable().optional(),
      ends_at: DateLikeSchema.nullable().optional(),
    })
    .nullable()
    .optional(),
  application_method: z
    .object({
      target_type: z.string(),
      currency_code: z.string().nullable().optional(),
      target_rules: z.array(StoredRuleSchema).nullable().optional(),
    })
    .nullable()
    .optional(),
})

const StoredCampaignSchema = z.object({
  id: z.string(),
  starts_at: DateLikeSchema.nullable().optional(),
  ends_at: DateLikeSchema.nullable().optional(),
  promotions: z.array(z.object({ id: z.string() })).nullable().optional(),
})

export type CampaignWindow = {
  starts_at: Date | null
  ends_at: Date | null
  promotion_ids: string[]
}

const PROMOTION_FIELDS = [
  "id",
  "type",
  "status",
  "campaign_id",
  "campaign.starts_at",
  "campaign.ends_at",
  "application_method.target_type",
  "application_method.currency_code",
  "application_method.target_rules.id",
  "application_method.target_rules.attribute",
  "application_method.target_rules.operator",
  "application_method.target_rules.values.value",
]

function toDate(value: string | Date | null | undefined): Date | null {
  return value ? new Date(value) : null
}

export function productIdsOf(rules: readonly PromotionRule[]): string[] {
  const ids = new Set<string>()
  for (const rule of rules) {
    if (rule.attribute === PRODUCT_RULE_ATTRIBUTE && PRODUCT_PICK_OPERATORS.has(rule.operator)) {
      for (const value of rule.values) {
        ids.add(value)
      }
    }
  }
  return [...ids]
}

// Amount and percentage off picked products are the same claim in law; a
// buy-get or an order/shipping discount names no product price.
export function isProductDiscount(state: PromotionDiscountState, now: Date): boolean {
  return (
    state.type === PromotionType.STANDARD &&
    state.status === PromotionStatus.ACTIVE &&
    state.target_type === ApplicationMethodTargetType.ITEMS &&
    !(state.campaign_ends_at && state.campaign_ends_at.getTime() <= now.getTime())
  )
}

export async function loadPromotionStates(
  query: Query,
  promotionIds: readonly string[]
): Promise<Map<string, PromotionDiscountState>> {
  const result = new Map<string, PromotionDiscountState>()
  if (promotionIds.length === 0) {
    return result
  }
  const { data } = await query.graph({
    entity: "promotion",
    fields: PROMOTION_FIELDS,
    filters: { id: [...promotionIds] },
  })
  for (const promotion of parseRows(StoredPromotionSchema, data)) {
    result.set(promotion.id, {
      campaign_id: promotion.campaign_id ?? null,
      type: promotion.type,
      status: promotion.status,
      target_type: promotion.application_method?.target_type ?? "",
      currency_code: promotion.application_method?.currency_code ?? null,
      target_rules: (promotion.application_method?.target_rules ?? []).map((rule) => ({
        id: rule.id,
        attribute: rule.attribute,
        operator: rule.operator,
        values: (rule.values ?? []).map((value) => value.value),
      })),
      campaign_starts_at: toDate(promotion.campaign?.starts_at),
      campaign_ends_at: toDate(promotion.campaign?.ends_at),
    })
  }
  return result
}

export async function loadCampaignWindow(query: Query, campaignId: string): Promise<CampaignWindow | null> {
  const { data } = await query.graph({
    entity: "campaign",
    fields: ["id", "starts_at", "ends_at", "promotions.id"],
    filters: { id: campaignId },
  })
  const campaign = parseFirstRow(StoredCampaignSchema, data)
  if (!campaign) {
    return null
  }
  return {
    starts_at: toDate(campaign.starts_at),
    ends_at: toDate(campaign.ends_at),
    promotion_ids: (campaign.promotions ?? []).map((promotion) => promotion.id),
  }
}

// The discount starts when its campaign does, or right away without one.
export async function promotionDiscountRequests(
  query: Query,
  state: PromotionDiscountState,
  productIds: readonly string[],
  now: Date
): Promise<VariantDiscountRequest[]> {
  if (productIds.length === 0 || !isProductDiscount(state, now)) {
    return []
  }
  const variantIdsByProduct = await listProductVariantIds(query, productIds)
  const startsAt = state.campaign_starts_at ?? now
  return [...variantIdsByProduct.values()].flat().map((variantId) => ({
    variant_id: variantId,
    currency_code: state.currency_code,
    starts_at: startsAt,
  }))
}

export async function assertPromotionProductsHistory(
  container: MedusaContainer,
  state: PromotionDiscountState,
  productIds: readonly string[],
  now: Date = new Date()
): Promise<void> {
  const query = container.resolve<Query>(ContainerRegistrationKeys.QUERY)
  await assertDiscountHistory(container, await promotionDiscountRequests(query, state, productIds, now))
}
