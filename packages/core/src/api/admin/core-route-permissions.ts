import {
  AuthenticatedMedusaRequest,
  MedusaNextFunction,
  MedusaResponse,
} from "@medusajs/framework"
import { PermissionRequirement, PermissionRight } from "@mercurjs/types"
import { z } from "zod"

import {
  AdminRoutePermission,
  getAdminRoutePermissions,
} from "../../permissions/admin-routes"
import {
  requireAnyPermission,
  requirePermission,
} from "../utils/permissions-middleware"

const byMethod = (method: string): PermissionRight =>
  method === "GET" ? "view" : method === "DELETE" ? "manage" : "edit"

/**
 * Only full admin users and secret keys hold store:edit; whatever the map does
 * not know stays closed to everyone else.
 */
const UNMAPPED_ROUTE: PermissionRequirement = { key: "store", right: "edit" }

// Product, category, collection and store forms share one upload route.
const UPLOAD_PERMISSIONS: PermissionRequirement[] = [
  { key: "products", right: "edit" },
  { key: "product_categories", right: "edit" },
  { key: "product_collections", right: "edit" },
  { key: "sellers", right: "edit" },
  UNMAPPED_ROUTE,
]

// First match wins, so specific rules come before their domain's catch-all.
export const CORE_ROUTE_PERMISSIONS: AdminRoutePermission[] = [
  { pattern: /^\/admin\/sellers\/[^/]+\/(approve|suspend|unsuspend|terminate|unterminate)$/, key: "sellers.approval" },
  { pattern: /^\/admin\/sellers\/[^/]+\/payment-details$/, key: "sellers.payment_details" },
  { pattern: /^\/admin\/sellers\/[^/]+\/members\/invites?(\/|$)/, key: "members.invites" },
  { pattern: /^\/admin\/sellers\/[^/]+\/members(\/|$)/, key: "members" },
  { pattern: /^\/admin\/sellers\/[^/]+\/products$/, key: "products" },
  { pattern: /^\/admin\/sellers(\/|$)/, key: "sellers" },
  { pattern: /^\/admin\/members(\/|$)/, key: "members" },
  { pattern: /^\/admin\/products\/[^/]+\/(confirm|reject|request-changes)$/, key: "products.review" },
  { pattern: /^\/admin\/product-changes\/[^/]+\/(confirm|decline|cancel)$/, key: "products.review" },

  { pattern: /^\/admin\/product-changes(\/|$)/, key: "product_changes" },
  { pattern: /^\/admin\/product-attributes(\/|$)/, key: "product_attributes" },
  { pattern: /^\/admin\/commission-rates(\/|$)/, key: "commission_rates" },
  { pattern: /^\/admin\/payouts(\/|$)/, key: "payouts" },

  {
    pattern: /^\/admin\/order-groups(\/|$)/,
    key: "order_groups",
    anyOf: [
      { key: "orders", right: "view" },
      { key: "order_groups", right: "view" },
    ],
  },
  { pattern: /^\/admin\/orders\/[^/]+\/(refund|credit-lines)/, key: "orders.refunds" },
  { pattern: /^\/admin\/payments\/[^/]+\/refund/, key: "orders.refunds" },
  { pattern: /^\/admin\/(returns|claims|exchanges)(\/|$)/, key: "orders.returns" },
  { pattern: /^\/admin\/(order-edits|order-changes)(\/|$)/, key: "orders.edits" },
  { pattern: /^\/admin\/(orders|draft-orders)(\/|$)/, key: "orders" },
  { pattern: /^\/admin\/(payments|payment-collections)(\/|$)/, key: "payments" },

  { pattern: /^\/admin\/customer-groups(\/|$)/, key: "customer_groups" },
  { pattern: /^\/admin\/customers(\/|$)/, key: "customers" },

  { pattern: /^\/admin\/product-categories(\/|$)/, key: "product_categories" },
  { pattern: /^\/admin\/collections(\/|$)/, key: "product_collections" },
  { pattern: /^\/admin\/product-types(\/|$)/, key: "product_types" },
  { pattern: /^\/admin\/product-tags(\/|$)/, key: "product_tags" },
  { pattern: /^\/admin\/(products|product-variants|product-options)(\/|$)/, key: "products" },
  { pattern: /^\/admin\/inventory-items(\/|$)/, key: "inventory_items" },
  { pattern: /^\/admin\/reservations(\/|$)/, key: "reservations" },
  { pattern: /^\/admin\/stock-locations(\/|$)/, key: "stock_locations" },
  { pattern: /^\/admin\/price-preferences(\/|$)/, key: "price_preferences" },
  { pattern: /^\/admin\/price-lists(\/|$)/, key: "price_lists" },
  { pattern: /^\/admin\/promotions(\/|$)/, key: "promotions" },
  { pattern: /^\/admin\/campaigns(\/|$)/, key: "campaigns" },
  { pattern: /^\/admin\/shipping-profiles(\/|$)/, key: "shipping_profiles" },
  { pattern: /^\/admin\/(shipping-options|shipping-option-types)(\/|$)/, key: "shipping_options" },
  { pattern: /^\/admin\/(fulfillment-sets|fulfillment-providers|fulfillments)(\/|$)/, key: "fulfillment_sets" },

  { pattern: /^\/admin\/(regions|currencies)(\/|$)/, key: "regions" },
  { pattern: /^\/admin\/(tax-regions|tax-rates|tax-providers)(\/|$)/, key: "tax_regions" },
  { pattern: /^\/admin\/sales-channels(\/|$)/, key: "sales_channels" },
  { pattern: /^\/admin\/return-reasons(\/|$)/, key: "return_reasons" },
  { pattern: /^\/admin\/refund-reasons(\/|$)/, key: "refund_reasons" },
  // The shell and most forms read the store (currencies, default region and sales channel).
  { pattern: /^\/admin\/stores(\/[^/]+)?$/, key: "store", methods: { GET: null } },
  { pattern: /^\/admin\/stores(\/|$)/, key: "store" },
  { pattern: /^\/admin\/invites(\/|$)/, key: "users" },
  // Reading and editing your own profile needs no users permission.
  { pattern: /^\/admin\/users\/me$/, key: "users", methods: { GET: null, POST: null } },
  { pattern: /^\/admin\/(users|rbac)(\/|$)/, key: "users" },
  { pattern: /^\/admin\/api-keys(\/|$)/, key: "api_keys" },
  { pattern: /^\/admin\/(translations|locales)(\/|$)/, key: "translations" },
  { pattern: /^\/admin\/notifications(\/|$)/, key: "notifications" },
  { pattern: /^\/admin\/workflows-executions(\/|$)/, key: "workflow_executions" },
  { pattern: /^\/admin\/feature-flags$/, key: "store", methods: { GET: null } },
  { pattern: /^\/admin\/uploads$/, key: "store", anyOf: UPLOAD_PERMISSIONS },
  // Search and index results cross every domain, so a domain right is not enough.
  {
    pattern: /^\/admin\/(search|search-indexes|index|views|property-labels|plugins|layouts|uploads)(\/|$)/,
    key: "store",
    methods: { GET: "edit", DELETE: "edit" },
  },
]

// Express matches paths without regard to case or a trailing slash.
const normalizePath = (path: string): string =>
  path.toLowerCase().replace(/\/+$/, "")

/** HEAD runs the GET handler. */
const normalizeMethod = (method: string): string => {
  const upper = method.toUpperCase()
  return upper === "HEAD" ? "GET" : upper
}

/** Any one of the listed rights is enough; null = open, undefined = unmapped. */
export function matchAdminRoute(
  path: string,
  method: string
): PermissionRequirement[] | null | undefined {
  const normalized = normalizePath(path)
  const rule = [...getAdminRoutePermissions(), ...CORE_ROUTE_PERMISSIONS].find(
    (candidate) => candidate.pattern.test(normalized)
  )

  if (!rule) {
    return undefined
  }

  if (rule.anyOf) {
    return rule.anyOf
  }

  const verb = normalizeMethod(method)
  const override = rule.methods?.[verb]
  if (override === null) {
    return null
  }

  return [{ key: rule.key, right: override ?? byMethod(verb) }]
}

export function matchCoreRoutePermission(
  path: string,
  method: string
): PermissionRequirement | null | undefined {
  const requirements = matchAdminRoute(path, method)
  return requirements ? requirements[0] : requirements
}

const BatchDeleteBodySchema = z.object({ delete: z.array(z.string()).min(1) })
const STATUS_FIELDS = ["status", "status_reason"]
const PREMIUM_FIELD = "is_premium"

const BATCH_PATTERN = /^\/admin\/products(\/[^/]+\/variants)?\/batch$/
const SELLER_PATTERN = /^\/admin\/sellers(\/[^/]+)?$/

/**
 * Rights a request needs because of what its body does, on top of its route's:
 * deleting through a batch route is deleting, and a store's status or premium
 * flag must not be reachable through its plain edit form.
 */
export function matchBodyPermissions(
  path: string,
  method: string,
  body: AuthenticatedMedusaRequest["body"]
): PermissionRequirement[] {
  if (normalizeMethod(method) !== "POST") {
    return []
  }

  const normalized = normalizePath(path)

  if (BATCH_PATTERN.test(normalized)) {
    return BatchDeleteBodySchema.safeParse(body).success
      ? [{ key: "products", right: "manage" }]
      : []
  }

  if (!SELLER_PATTERN.test(normalized)) {
    return []
  }

  const sent = Object.keys(body ?? {})
  const requirements: PermissionRequirement[] = []
  if (STATUS_FIELDS.some((field) => sent.includes(field))) {
    requirements.push({ key: "sellers.approval", right: "edit" })
  }
  if (sent.includes(PREMIUM_FIELD)) {
    requirements.push({ key: "sellers.premium", right: "edit" })
  }
  return requirements
}

/**
 * Guards every /admin route: core Medusa's, Mercur's and the project's own
 * (defineAdminRoutePermissions). The map is Mercur's own and deliberately
 * independent of Medusa's route `policies` declarations.
 */
export function enforceCoreRoutePermissions(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
): void {
  const path = (req.originalUrl ?? req.url).split("?")[0]
  const requirements = matchAdminRoute(path, req.method)

  if (requirements === null) {
    return next()
  }

  const checks = [
    requireAnyPermission(requirements ?? [UNMAPPED_ROUTE]),
    ...matchBodyPermissions(path, req.method, req.body).map(({ key, right }) =>
      requirePermission(key, right)
    ),
  ]

  const run = (index: number): void => {
    const check = checks[index]
    if (!check) {
      return next()
    }
    check(req, res, (error?: Error | string) => (error ? next(error) : run(index + 1)))
  }

  return run(0)
}
