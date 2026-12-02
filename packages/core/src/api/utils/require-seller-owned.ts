import {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaResponse,
} from "@medusajs/framework/http"
import { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import { validateSellerFulfillmentSet, validateFulfillmentSetServiceZone } from "../vendor/fulfillment-sets/helpers"
import { validatePriceListPrices, validateSellerPriceList } from "../vendor/price-lists/helpers"
import { ensureSellerOwnsProduct, ensureSellerOwnsVariants } from "../vendor/products/helpers"
import { validateSellerShippingOption } from "../vendor/shipping-options/helpers"
import { validateSellerStockLocations } from "../vendor/stock-locations/helpers"
import { getSellerId } from "./seller-context"

/**
 * Where an id is read from: `params.<name>` or `body.<path>`, where a
 * segment ending in `[]` walks every item of that array, e.g.
 * `body.prices[].variant_id` or `body.delete[]`. The body is the validated
 * body, so the middleware goes after `validateAndTransformBody`.
 */
export type OwnershipSource = `params.${string}` | `body.${string}`

type OwnershipCheck = (
  context: { scope: MedusaContainer; sellerId: string; within?: string },
  ids: string[]
) => Promise<void>

const eachId =
  (check: (scope: MedusaContainer, sellerId: string, id: string) => Promise<void>): OwnershipCheck =>
  async ({ scope, sellerId }, ids) => {
    await Promise.all(ids.map((id) => check(scope, sellerId, id)))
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
 * Each entity reuses the route group's own ownership helper. The ones with
 * a parent (`within`) check that the ids belong to that parent record, whose
 * own ownership is declared separately before them.
 */
const OWNERSHIP_CHECKS = {
  product: async ({ scope, sellerId }, ids) =>
    ensureSellerOwnsProduct(scope, sellerId, ids),
  product_variant: async ({ scope, sellerId }, ids) =>
    ensureSellerOwnsVariants(scope, sellerId, ids),
  price_list: eachId(validateSellerPriceList),
  price_list_price: withinParent(validatePriceListPrices),
  shipping_option: eachId(validateSellerShippingOption),
  stock_location: async ({ scope, sellerId }, ids) =>
    validateSellerStockLocations(scope, sellerId, ids),
  fulfillment_set: eachId(validateSellerFulfillmentSet),
  fulfillment_set_service_zone: withinParent(async (scope, setId, ids) => {
    await Promise.all(
      ids.map((id) => validateFulfillmentSetServiceZone(scope, setId, id))
    )
  }),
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
          { scope: req.scope, sellerId: getSellerId(req), within: parentId },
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
