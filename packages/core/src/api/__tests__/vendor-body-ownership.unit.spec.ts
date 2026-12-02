jest.mock("sanitize-html", () =>
  Object.assign(
    jest.fn((value: string) => value),
    { simpleTransform: jest.fn() }
  )
)

const BODY_SCHEMA = Symbol.for("test:body-schema")

function mockWithSchema(actual: Record<string, unknown>) {
  return {
    ...actual,
    validateAndTransformBody: (schema: unknown) =>
      Object.assign(
        (actual.validateAndTransformBody as (s: unknown) => object)(schema),
        { [Symbol.for("test:body-schema")]: schema }
      ),
  }
}

jest.mock("@medusajs/framework", () =>
  mockWithSchema(jest.requireActual("@medusajs/framework"))
)
jest.mock("@medusajs/framework/http", () =>
  mockWithSchema(jest.requireActual("@medusajs/framework/http"))
)

import { MiddlewareRoute } from "@medusajs/framework/http"

import { vendorMiddlewares } from "../vendor/middlewares"
import {
  SELLER_OWNED,
  SellerOwnedRequirement,
} from "../utils/require-seller-owned"

/**
 * Body ids that name platform-wide records every seller may use (regions,
 * fulfillment providers, the marketplace catalog of collections and
 * categories, sales channels) or free text that only looks like an id.
 * Anything else that names a record is declared with `requireSellerOwned`
 * on its route.
 */
const PLATFORM_KEYS = new Set([
  "region_id",
  "provider_id",
  "collection_id",
  "external_id",
  "tax_id",
])

const PLATFORM_ROUTE_FIELDS = new Set([
  "POST /vendor/products body.categories[].id",
  "POST /vendor/products/:id body.categories[].id",
  "POST /vendor/stock-locations/:id/fulfillment-providers body.add[]",
  "POST /vendor/stock-locations/:id/fulfillment-providers body.remove[]",
  "POST /vendor/stock-locations/:id/sales-channels body.add[]",
  "POST /vendor/stock-locations/:id/sales-channels body.remove[]",
])

/**
 * Fields still checked inside the route handler or the route group's own
 * middleware, or not yet triaged. Part 9f-2c moves each one to
 * `requireSellerOwned` (or into the platform lists above, with a reason)
 * and empties this list. It can only shrink: an entry that is no longer
 * unchecked fails the stale test below, and a new unchecked field fails
 * the main test.
 */
const PENDING_9F2C = new Set([
  "POST /vendor/campaigns/:id/promotions body.add[]",
  "POST /vendor/campaigns/:id/promotions body.remove[]",
  "POST /vendor/claims body.order_id",
  "POST /vendor/claims body.reason_id",
  "POST /vendor/claims/:id/claim-items body.items[].id",
  "POST /vendor/claims/:id/claim-items/:action_id body.reason_id",
  "POST /vendor/claims/:id/inbound/items body.items[].id",
  "POST /vendor/claims/:id/inbound/items body.items[].reason_id",
  "POST /vendor/claims/:id/inbound/items/:action_id body.reason_id",
  "POST /vendor/claims/:id/outbound/items body.items[].variant_id",
  "POST /vendor/customer-groups/:id/customers body.add[]",
  "POST /vendor/customer-groups/:id/customers body.remove[]",
  "POST /vendor/customers/:id/customer-groups body.add[]",
  "POST /vendor/customers/:id/customer-groups body.remove[]",
  "POST /vendor/exchanges body.order_id",
  "POST /vendor/exchanges/:id/inbound/items body.items[].id",
  "POST /vendor/exchanges/:id/inbound/items body.items[].reason_id",
  "POST /vendor/exchanges/:id/inbound/items/:action_id body.reason_id",
  "POST /vendor/exchanges/:id/outbound/items body.items[].variant_id",
  "POST /vendor/fulfillment-sets/:id/service-zones/:zone_id body.geo_zones[].id",
  "POST /vendor/inventory-items body.location_levels[].location_id",
  "POST /vendor/inventory-items/:id/location-levels body.location_id",
  "POST /vendor/inventory-items/:id/location-levels/batch body.create[].location_id",
  "POST /vendor/inventory-items/:id/location-levels/batch body.delete[]",
  "POST /vendor/inventory-items/:id/location-levels/batch body.update[].id",
  "POST /vendor/inventory-items/:id/location-levels/batch body.update[].location_id",
  "POST /vendor/inventory-items/location-levels/batch body.create[].inventory_item_id",
  "POST /vendor/inventory-items/location-levels/batch body.create[].location_id",
  "POST /vendor/inventory-items/location-levels/batch body.delete[]",
  "POST /vendor/order-edits body.order_id",
  "POST /vendor/order-edits/:id/items body.items[].variant_id",
  "POST /vendor/orders/:id/fulfillments body.items[].id",
  "POST /vendor/orders/:id/fulfillments/:fulfillment_id/shipments body.items[].id",
  "POST /vendor/payments/:id/refund body.refund_reason_id",
  "POST /vendor/price-lists/:id/products body.add[]",
  "POST /vendor/price-lists/:id/products body.remove[]",
  "POST /vendor/product-categories/:id/products body.add[]",
  "POST /vendor/product-categories/:id/products body.remove[]",
  "POST /vendor/products body.attributes[].id",
  "POST /vendor/products body.attributes[].value_ids[]",
  "POST /vendor/products body.shipping_profile_id",
  "POST /vendor/products body.type_id",
  "POST /vendor/products body.variants[].inventory[].location_id",
  "POST /vendor/products/:id body.images[].id",
  "POST /vendor/products/:id body.shipping_profile_id",
  "POST /vendor/products/:id body.type_id",
  "POST /vendor/products/:id body.variants[].id",
  "POST /vendor/products/:id/attributes/batch body.add[].id",
  "POST /vendor/products/:id/attributes/batch body.add[].value_ids[]",
  "POST /vendor/products/:id/attributes/batch body.remove[]",
  "POST /vendor/products/:id/attributes/batch body.update[].id",
  "POST /vendor/products/:id/attributes/batch body.update[].remove[]",
  "POST /vendor/products/:id/attributes/batch body.update[].value_ids[]",
  "POST /vendor/products/:id/variants body.inventory[].location_id",
  "POST /vendor/products/:id/variants/:variant_id body.images.add[]",
  "POST /vendor/products/:id/variants/:variant_id body.images.remove[]",
  "POST /vendor/products/:id/variants/:variant_id body.prices[].id",
  "POST /vendor/promotions body.campaign_id",
  "POST /vendor/promotions/:id body.campaign_id",
  "POST /vendor/promotions/:id/buy-rules/batch body.delete[]",
  "POST /vendor/promotions/:id/buy-rules/batch body.update[].id",
  "POST /vendor/promotions/:id/rules/batch body.delete[]",
  "POST /vendor/promotions/:id/rules/batch body.update[].id",
  "POST /vendor/promotions/:id/target-rules/batch body.delete[]",
  "POST /vendor/promotions/:id/target-rules/batch body.update[].id",
  "POST /vendor/reservations body.inventory_item_id",
  "POST /vendor/reservations body.line_item_id",
  "POST /vendor/returns body.order_id",
  "POST /vendor/returns/:id/dismiss-items body.items[].id",
  "POST /vendor/returns/:id/dismiss-items/:action_id body.reason_id",
  "POST /vendor/returns/:id/receive-items body.items[].id",
  "POST /vendor/returns/:id/receive-items/:action_id body.reason_id",
  "POST /vendor/returns/:id/request-items body.items[].id",
  "POST /vendor/returns/:id/request-items body.items[].reason_id",
  "POST /vendor/returns/:id/request-items/:action_id body.reason_id",
  "POST /vendor/sales-channels/:id/products body.add[]",
  "POST /vendor/sales-channels/:id/products body.remove[]",
  "POST /vendor/sellers/select body.seller_id",
  "POST /vendor/shipping-options body.service_zone_id",
  "POST /vendor/shipping-options body.shipping_profile_id",
  "POST /vendor/shipping-options body.type_id",
  "POST /vendor/shipping-options/:id body.prices[].id",
  "POST /vendor/shipping-options/:id body.rules[].id",
  "POST /vendor/shipping-options/:id body.shipping_profile_id",
  "POST /vendor/shipping-options/:id body.type_id",
  "POST /vendor/shipping-options/:id/rules/batch body.delete[]",
  "POST /vendor/shipping-options/:id/rules/batch body.update[].id",
  "POST /vendor/stock-locations body.address_id",
  "POST /vendor/stock-locations/:id body.address_id",
])

type Def = Record<string, unknown>

const defOf = (schema: unknown): Def | undefined => {
  if (!schema || typeof schema !== "object") {
    return undefined
  }
  const zod4 = (schema as { _zod?: { def?: Def } })._zod?.def
  return zod4 ?? (schema as { _def?: Def })._def
}

const kindOf = (def: Def): string =>
  String(def.type ?? def.typeName ?? "")
    .replace(/^Zod/, "")
    .toLowerCase()

const isIdKey = (key: string, nested: boolean): boolean =>
  /_ids?$/.test(key) ||
  (nested && key === "id") ||
  ["add", "remove", "delete"].includes(key)

const isStringLike = (schema: unknown, depth = 0): boolean => {
  const def = defOf(schema)
  if (!def || depth > 20) {
    return false
  }
  const kind = kindOf(def)
  if (kind === "string") {
    return true
  }
  const inner = def.innerType ?? def.schema ?? def.in
  return inner ? isStringLike(inner, depth + 1) : false
}

const collectIdPaths = (
  schema: unknown,
  prefix: string,
  seen: Set<unknown>,
  nested = false
): string[] => {
  const def = defOf(schema)
  if (!def || seen.has(schema)) {
    return []
  }
  seen.add(schema)

  const kind = kindOf(def)
  const recurse = (inner: unknown, p = prefix, n = nested) =>
    collectIdPaths(inner, p, seen, n)

  switch (kind) {
    case "object": {
      const shape =
        typeof def.shape === "function"
          ? (def.shape as () => Record<string, unknown>)()
          : (def.shape as Record<string, unknown>)
      return Object.entries(shape ?? {}).flatMap(([key, value]) => {
        const path = prefix ? `${prefix}.${key}` : key
        const own = isIdKey(key, nested) ? idLeafPaths(value, path) : []
        return [...own, ...recurse(value, path, true)]
      })
    }
    case "array":
      return recurse(def.element ?? def.type, `${prefix}[]`)
    case "optional":
    case "nullable":
    case "default":
    case "prefault":
    case "nonoptional":
    case "readonly":
    case "catch":
    case "branded":
      return recurse(def.innerType ?? def.type)
    case "effects":
      return recurse(def.schema)
    case "pipe":
    case "pipeline":
      return [...recurse(def.in), ...recurse(def.out)]
    case "union":
    case "discriminatedunion":
      return ((def.options as unknown[]) ?? []).flatMap((option) => recurse(option))
    case "intersection":
      return [...recurse(def.left), ...recurse(def.right)]
    case "lazy":
      return recurse((def.getter as () => unknown)())
    default:
      return []
  }
}

const unwrapArray = (schema: unknown, depth = 0): unknown => {
  const def = defOf(schema)
  if (!def || depth > 20) {
    return undefined
  }
  const kind = kindOf(def)
  if (kind === "array") {
    return def.element ?? def.type
  }
  const inner = def.innerType ?? def.schema ?? def.in
  return inner ? unwrapArray(inner, depth + 1) : undefined
}

const idLeafPaths = (schema: unknown, path: string): string[] => {
  if (isStringLike(schema)) {
    return [path]
  }
  const element = unwrapArray(schema)
  return element && isStringLike(element) ? [`${path}[]`] : []
}

const resolveSchema = (schema: unknown): unknown =>
  typeof schema === "function" ? (schema as (v?: unknown) => unknown)(undefined) : schema

type RouteBody = { route: string; fields: string[]; declared: string[] }

const writeRoutes = (routes: MiddlewareRoute[]): RouteBody[] =>
  routes
    .filter((route) => {
      const methods = route.method
        ? Array.isArray(route.method)
          ? route.method
          : [route.method]
        : []
      return methods.some((method) => method === "POST" || method === "DELETE")
    })
    .flatMap((route) => {
      const middlewares = (route.middlewares ?? []) as unknown as Record<
        symbol,
        unknown
      >[]
      const schemas = middlewares
        .map((middleware) => middleware[BODY_SCHEMA])
        .filter((schema) => schema !== undefined)
      if (!schemas.length) {
        return []
      }
      const fields = [
        ...new Set(
          schemas.flatMap((schema) =>
            collectIdPaths(resolveSchema(schema), "", new Set())
          )
        ),
      ]
      const declared = middlewares
        .map((middleware) => middleware[SELLER_OWNED] as SellerOwnedRequirement | undefined)
        .filter((requirement): requirement is SellerOwnedRequirement => !!requirement)
        .flatMap((requirement) =>
          requirement.from
            .filter((source) => source.startsWith("body."))
            .map((source) => source.slice("body.".length))
        )
      return [{ route: `${route.method} ${String(route.matcher)}`, fields, declared }]
    })

const leafKey = (path: string): string =>
  path.replace(/\[\]/g, "").split(".").pop() ?? path

describe("vendor body ownership", () => {
  const routes = writeRoutes(vendorMiddlewares)

  it("finds the body validators of the vendor write routes", () => {
    expect(routes.length).toBeGreaterThan(50)
    expect(
      routes.find((route) => route.route.includes("/vendor/price-lists/:id/prices/batch"))
        ?.fields
    ).toEqual(expect.arrayContaining(["create[].variant_id", "update[].id", "delete[]"]))
  })

  const unchecked = routes.flatMap(({ route, fields, declared }) =>
    fields
      .filter((field) => !declared.includes(field))
      .map((field) => `${route} body.${field}`)
      .filter(
        (entry) =>
          !PLATFORM_KEYS.has(leafKey(entry)) && !PLATFORM_ROUTE_FIELDS.has(entry)
      )
  )

  it("checks every id in a vendor request body for ownership or names it a platform record", () => {
    expect(unchecked.filter((entry) => !PENDING_9F2C.has(entry))).toEqual([])
  })

  it("keeps the pending list to fields that are still unchecked", () => {
    expect([...PENDING_9F2C].filter((entry) => !unchecked.includes(entry))).toEqual([])
  })

  it("declares only fields the body actually has", () => {
    const stale = routes.flatMap(({ route, fields, declared }) =>
      declared
        .filter((field) => !fields.includes(field))
        .map((field) => `${route} body.${field}`)
    )

    expect(stale).toEqual([])
  })
})
