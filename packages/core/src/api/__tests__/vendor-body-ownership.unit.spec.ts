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
 * Body ids that name platform-wide records every seller may use, or free
 * text that only looks like an id. Each one is read-only on the vendor API
 * and has no seller link:
 * - region_id, provider_id, tax_id: marketplace regions, fulfillment and
 *   payment providers, tax settings.
 * - collection_id: the marketplace collection catalog.
 * - external_id: free text from an outside system.
 * - refund_reason_id: refund reasons are admin-managed; GET /vendor/refund-reasons
 *   lists them all, unfiltered.
 * - type_id: product types and shipping option types are admin-managed;
 *   /vendor/product-types and /vendor/shipping-option-types are GET only.
 * Anything else that names a record is declared with `requireSellerOwned`
 * on its route.
 */
const PLATFORM_KEYS = new Set([
  "region_id",
  "provider_id",
  "collection_id",
  "external_id",
  "tax_id",
  "refund_reason_id",
  "type_id",
])

/**
 * Route fields that name platform records: categories and tags are the
 * marketplace catalog (GET only on the vendor API, no seller link), and
 * fulfillment providers and sales channels are platform settings.
 */
const PLATFORM_ROUTE_FIELDS = new Set([
  "POST /vendor/products body.categories[].id",
  "POST /vendor/products/:id body.categories[].id",
  "POST /vendor/products body.tags[].id",
  "POST /vendor/products/:id body.tags[].id",
  "POST /vendor/stock-locations/:id/fulfillment-providers body.add[]",
  "POST /vendor/stock-locations/:id/fulfillment-providers body.remove[]",
  "POST /vendor/stock-locations/:id/sales-channels body.add[]",
  "POST /vendor/stock-locations/:id/sales-channels body.remove[]",
])

/**
 * Product fields whose ids go through the product change pipeline
 * (images, variants, variant prices and images, attributes). Part 9f-2c-2
 * checks each one in Medusa and the product-edit workflows, declares it with
 * `requireSellerOwned` (or names it a platform record, with a reason) and
 * removes this list. It can only shrink: an entry that is no longer
 * unchecked fails the stale test below, and a new unchecked field fails the
 * main test.
 */
const PENDING_9F2C = new Set([
  "POST /vendor/products body.attributes[].id",
  "POST /vendor/products body.attributes[].value_ids[]",
  "POST /vendor/products/:id body.images[].id",
  "POST /vendor/products/:id body.variants[].id",
  "POST /vendor/products/:id/attributes/batch body.add[].id",
  "POST /vendor/products/:id/attributes/batch body.add[].value_ids[]",
  "POST /vendor/products/:id/attributes/batch body.remove[]",
  "POST /vendor/products/:id/attributes/batch body.update[].id",
  "POST /vendor/products/:id/attributes/batch body.update[].remove[]",
  "POST /vendor/products/:id/attributes/batch body.update[].value_ids[]",
  "POST /vendor/products/:id/variants/:variant_id body.images.add[]",
  "POST /vendor/products/:id/variants/:variant_id body.images.remove[]",
  "POST /vendor/products/:id/variants/:variant_id body.prices[].id",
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
  // `seen` holds the schemas on the current path only (a cycle guard): the
  // same schema reused under two keys, e.g. `create` and `update`, is walked
  // under both.
  if (!def || seen.has(schema)) {
    return []
  }
  seen.add(schema)
  try {
    return collectFromDef(def, prefix, seen, nested)
  } finally {
    seen.delete(schema)
  }
}

const collectFromDef = (
  def: Def,
  prefix: string,
  seen: Set<unknown>,
  nested: boolean
): string[] => {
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
