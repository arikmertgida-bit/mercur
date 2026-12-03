import {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaResponse,
} from "@medusajs/framework/http"
import { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import { validateSellerCampaign } from "../vendor/campaigns/helpers"
import { validateSellerCustomerGroup } from "../vendor/customer-groups/helpers"
import { validateSellerCustomer } from "../vendor/customers/helpers"
import {
  validateFulfillmentSetServiceZone,
  validateSellerFulfillmentSet,
  validateServiceZoneGeoZones,
} from "../vendor/fulfillment-sets/helpers"
import {
  validateSellerInventoryItems,
  validateSellerInventoryLevels,
} from "../vendor/inventory-items/helpers"
import {
  getOrderIdOf,
  OrderChildEntity,
  validateOrderLineItems,
  validateSellerOrder,
  validateSellerOrderLineItems,
} from "../vendor/orders/helpers"
import { validatePriceListPrices, validateSellerPriceList } from "../vendor/price-lists/helpers"
import {
  validateProductAttributeValuesFor,
  validateProductAttributesFor,
} from "../vendor/product-attributes/helpers"
import {
  ensureSellerOwnsProduct,
  ensureSellerOwnsVariants,
  validateProductImages,
  validateProductVariantsOfProduct,
  validateVariantPrices,
} from "../vendor/products/helpers"
import {
  PromotionRuleKind,
  validatePromotionRules,
  validateSellerPromotions,
} from "../vendor/promotions/helpers"
import { validateMemberOfSellers } from "../vendor/sellers/helpers"
import {
  validateSellerServiceZone,
  validateSellerShippingOption,
  validateShippingOptionChildIds,
} from "../vendor/shipping-options/helpers"
import { validateSellerShippingProfiles } from "../vendor/shipping-profiles/helpers"
import {
  validateSellerStockLocationAddresses,
  validateSellerStockLocations,
} from "../vendor/stock-locations/helpers"
import {
  RequestableEntity,
  validateVisibleRequestRecords,
} from "../../utils/request-visibility"
import { getSellerId } from "./seller-context"

/**
 * Where an id is read from: `params.<name>` or `body.<path>`, where a
 * segment ending in `[]` walks every item of that array, e.g.
 * `body.prices[].variant_id` or `body.delete[]`. The body is the validated
 * body, so the middleware goes after `validateAndTransformBody`.
 */
export type OwnershipSource = `params.${string}` | `body.${string}`

type OwnershipContext = {
  scope: MedusaContainer
  /** Read lazily: `/vendor/sellers/select` runs before a seller is chosen. */
  sellerId: () => string
  actorId: string
  within?: string
}

type OwnershipCheck = (context: OwnershipContext, ids: string[]) => Promise<void>

const forSeller =
  (check: (scope: MedusaContainer, sellerId: string, ids: string[]) => Promise<void>): OwnershipCheck =>
  async ({ scope, sellerId }, ids) =>
    check(scope, sellerId(), ids)

const eachId =
  (check: (scope: MedusaContainer, sellerId: string, id: string) => Promise<void>): OwnershipCheck =>
  async ({ scope, sellerId }, ids) => {
    const seller = sellerId()
    await Promise.all(ids.map((id) => check(scope, seller, id)))
  }

const withinParent =
  (check: (scope: MedusaContainer, parentId: string, ids: string[]) => Promise<void>): OwnershipCheck =>
  async ({ scope, within }, ids) => {
    if (!within) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        "Parent record was not found"
      )
    }
    await check(scope, within, ids)
  }

/**
 * Platform catalog records a seller may name once they are visible: created
 * by an admin, or requested and accepted.
 */
const visibleRequestRecords =
  (entity: RequestableEntity): OwnershipCheck =>
  async ({ scope }, ids) =>
    validateVisibleRequestRecords(scope, entity, ids)

const rulesOf = (kind: PromotionRuleKind): OwnershipCheck =>
  withinParent((scope, promotionId, ids) =>
    validatePromotionRules(scope, promotionId, ids, kind)
  )

const itemsOfOrderOf = (entity: OrderChildEntity): OwnershipCheck =>
  withinParent(async (scope, parentId, ids) =>
    validateOrderLineItems(scope, await getOrderIdOf(scope, entity, parentId), ids)
  )

/**
 * Each entity reuses the route group's own ownership helper. The ones with
 * a parent (`within`) check that the ids belong to that parent record, whose
 * own ownership is declared separately before them.
 */
const OWNERSHIP_CHECKS = {
  product: forSeller(ensureSellerOwnsProduct),
  product_variant: forSeller(ensureSellerOwnsVariants),
  product_variant_of_product: withinParent(validateProductVariantsOfProduct),
  product_image: withinParent(validateProductImages),
  variant_price: withinParent(validateVariantPrices),
  // `within` is the product; without one (a product being created) only
  // global attributes and their values are usable.
  product_attribute: async ({ scope, within }, ids) =>
    validateProductAttributesFor(scope, within, ids),
  product_attribute_value: async ({ scope, within }, ids) =>
    validateProductAttributeValuesFor(scope, within, ids),
  price_list: eachId(validateSellerPriceList),
  price_list_price: withinParent(validatePriceListPrices),
  shipping_option: eachId(validateSellerShippingOption),
  shipping_option_price: withinParent((scope, optionId, ids) =>
    validateShippingOptionChildIds(scope, optionId, { price_ids: ids })
  ),
  shipping_option_rule: withinParent((scope, optionId, ids) =>
    validateShippingOptionChildIds(scope, optionId, { rule_ids: ids })
  ),
  shipping_profile: forSeller(validateSellerShippingProfiles),
  service_zone: eachId(validateSellerServiceZone),
  stock_location: forSeller(validateSellerStockLocations),
  stock_location_address: forSeller(validateSellerStockLocationAddresses),
  fulfillment_set: eachId(validateSellerFulfillmentSet),
  fulfillment_set_service_zone: withinParent(async (scope, setId, ids) => {
    await Promise.all(
      ids.map((id) => validateFulfillmentSetServiceZone(scope, setId, id))
    )
  }),
  geo_zone: withinParent(validateServiceZoneGeoZones),
  inventory_item: forSeller(validateSellerInventoryItems),
  inventory_level: forSeller(validateSellerInventoryLevels),
  customer: forSeller(validateSellerCustomer),
  customer_group: forSeller(validateSellerCustomerGroup),
  campaign: eachId(validateSellerCampaign),
  promotion: forSeller(validateSellerPromotions),
  promotion_rule: rulesOf("rules"),
  promotion_target_rule: rulesOf("target_rules"),
  promotion_buy_rule: rulesOf("buy_rules"),
  order: forSeller(validateSellerOrder),
  order_line_item: forSeller(validateSellerOrderLineItems),
  order_item: withinParent(validateOrderLineItems),
  claim_order_item: itemsOfOrderOf("order_claim"),
  exchange_order_item: itemsOfOrderOf("order_exchange"),
  return_order_item: itemsOfOrderOf("return"),
  return_reason: visibleRequestRecords("return_reason"),
  product_tag: visibleRequestRecords("product_tag"),
  product_type: visibleRequestRecords("product_type"),
  product_category: visibleRequestRecords("product_category"),
  product_collection: visibleRequestRecords("product_collection"),
  seller_membership: async ({ scope, actorId }, ids) =>
    validateMemberOfSellers(scope, actorId, ids),
} satisfies Record<string, OwnershipCheck>

export type SellerOwnedEntity = keyof typeof OWNERSHIP_CHECKS

export interface SellerOwnedRequirement {
  entity: SellerOwnedEntity
  from: OwnershipSource[]
  within?: OwnershipSource
}

export const SELLER_OWNED = Symbol.for("mercur:seller-owned")

type RequestValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | RequestValue[]
  | { [key: string]: RequestValue }

type RequestRecord = { [key: string]: RequestValue }

const isRecord = (value: RequestValue): value is RequestRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const collectIds = (value: RequestValue, segments: string[]): string[] => {
  if (!segments.length) {
    if (typeof value === "string") {
      return [value]
    }
    return []
  }

  const [head, ...rest] = segments
  const walksArray = head.endsWith("[]")
  const key = walksArray ? head.slice(0, -2) : head
  const next = isRecord(value) ? value[key] : undefined

  if (walksArray) {
    return Array.isArray(next) ? next.flatMap((item) => collectIds(item, rest)) : []
  }

  return collectIds(next, rest)
}

/** The distinct, non-empty ids a request carries at the given sources. */
export const readOwnershipIds = (
  request: { params: RequestRecord; body: RequestValue },
  sources: OwnershipSource[]
): string[] => {
  const ids = sources.flatMap((source) => {
    const [root, ...segments] = source.split(".")
    return collectIds(root === "params" ? request.params : request.body, segments)
  })

  return Array.from(new Set(ids.filter((id) => id.length > 0)))
}

/**
 * Declares, next to `requirePermission`, that the ids a vendor request names
 * must belong to the seller. A record that does not exist and one that
 * belongs to another seller answer the same 404, so a seller cannot learn
 * that another store's record exists.
 */
export function requireSellerOwned({
  entity,
  from,
  within,
}: {
  entity: SellerOwnedEntity
  from: OwnershipSource | OwnershipSource[]
  within?: OwnershipSource
}) {
  const sources = Array.isArray(from) ? from : [from]
  const requirement: SellerOwnedRequirement = { entity, from: sources, within }

  const middleware = async (
    req: AuthenticatedMedusaRequest<RequestValue>,
    _res: MedusaResponse,
    next: MedusaNextFunction
  ): Promise<void> => {
    try {
      const request = { params: req.params, body: req.validatedBody }
      const ids = readOwnershipIds(request, sources)

      if (ids.length) {
        const [parentId] = within ? readOwnershipIds(request, [within]) : []
        await OWNERSHIP_CHECKS[entity](
          {
            scope: req.scope,
            sellerId: () => getSellerId(req),
            actorId: req.auth_context?.actor_id ?? "",
            within: parentId,
          },
          ids
        )
      }

      return next()
    } catch (error) {
      return next(error)
    }
  }

  return Object.assign(middleware, { [SELLER_OWNED]: requirement })
}
