import {
  MemberAreaPermissions,
  PermissionDefinition,
  PermissionMap,
} from "@mercurjs/types"
import { MedusaError } from "@medusajs/framework/utils"
import { ADMIN_PERMISSIONS_INVALID_CODE } from "@mercurjs/core/api/utils/admin-error-codes"
import { grantAll } from "@mercurjs/core/permissions/registry"

import { KAYI_ADMIN_PERMISSION, KAYI_VENDOR_PERMISSION } from "../../permissions"
import {
  AreaRequirement,
  expandAreas,
  isValidAreaGrant,
  PermissionArea,
  toCatalogPermissions,
} from "./permission-areas"

/**
 * The rows of the admin invite checkbox table (approved by the owner on
 * 2026-11-30). Marketplace settings, sales channel edits, store member and
 * bank detail edits, translations and workflow records are not areas: only
 * the administration role holds them. Admin users and API keys are the
 * founder's alone.
 */
export const ADMIN_PERMISSION_AREA = {
  STORES: "stores",
  STORE_APPROVAL: "store_approval",
  STORE_MEMBERS: "store_members",
  ORDERS: "orders",
  RETURNS: "returns",
  REFUNDS: "refunds",
  CUSTOMERS: "customers",
  PRODUCTS: "products",
  CATALOG: "catalog",
  REQUESTS: "requests",
  INVENTORY: "inventory",
  SHIPPING: "shipping",
  PRICE_LISTS: "price_lists",
  PROMOTIONS: "promotions",
  COMMISSIONS: "commissions",
  PAYOUTS: "payouts",
  REVIEWS: "reviews",
  PRODUCT_REPORTS: "product_reports",
  WISHLISTS: "wishlists",
  MESSAGES: "messages",
  REGIONS: "regions",
  REASONS: "reasons",
  DASHBOARD: "dashboard",
} as const

export type AdminPermissionAreaId =
  (typeof ADMIN_PERMISSION_AREA)[keyof typeof ADMIN_PERMISSION_AREA]

export type AdminPermissionArea = PermissionArea<AdminPermissionAreaId>
export type AdminAreaRequirement = AreaRequirement<AdminPermissionAreaId>

const A = ADMIN_PERMISSION_AREA

const needsView = (area: AdminPermissionAreaId): AdminAreaRequirement => ({
  from: "view",
  area,
  right: "view",
})

const editNeedsView = (area: AdminPermissionAreaId): AdminAreaRequirement => ({
  from: "edit",
  area,
  right: "view",
})

export const ADMIN_PERMISSION_AREAS: AdminPermissionArea[] = [
  { id: A.STORES, max_right: "edit", keys: [{ key: "sellers" }] },
  {
    id: A.STORE_APPROVAL,
    min_right: "edit",
    max_right: "edit",
    keys: [{ key: "sellers.approval" }, { key: "sellers.premium" }],
    requires: [needsView(A.STORES)],
  },
  {
    id: A.STORE_MEMBERS,
    max_right: "view",
    keys: [{ key: "members" }, { key: "members.invites" }],
    requires: [needsView(A.STORES)],
  },
  {
    id: A.ORDERS,
    max_right: "manage",
    keys: [{ key: "orders" }, { key: "orders.edits" }, { key: "order_groups", max: "view" }],
  },
  {
    id: A.RETURNS,
    max_right: "manage",
    keys: [{ key: "orders.returns" }],
    requires: [needsView(A.ORDERS)],
  },
  {
    id: A.REFUNDS,
    max_right: "edit",
    keys: [{ key: "orders.refunds" }, { key: "payments" }],
    requires: [needsView(A.ORDERS)],
  },
  { id: A.CUSTOMERS, max_right: "manage", keys: [{ key: "customers" }, { key: "customer_groups" }] },
  {
    id: A.PRODUCTS,
    max_right: "manage",
    keys: [
      { key: "products" },
      { key: "products.review", from: "edit", max: "edit" },
      { key: "product_changes", max: "edit" },
      { key: "product_attributes" },
    ],
    requires: [
      needsView(A.CATALOG),
      editNeedsView(A.STORES),
      editNeedsView(A.INVENTORY),
      editNeedsView(A.SHIPPING),
    ],
  },
  {
    id: A.CATALOG,
    max_right: "manage",
    keys: [
      { key: "product_categories" },
      { key: "product_collections" },
      { key: "product_types" },
      { key: "product_tags" },
    ],
  },
  {
    id: A.REQUESTS,
    max_right: "edit",
    keys: [{ key: KAYI_ADMIN_PERMISSION.REQUESTS }],
    requires: [needsView(A.CATALOG)],
  },
  {
    id: A.INVENTORY,
    max_right: "manage",
    keys: [{ key: "inventory_items" }, { key: "reservations" }, { key: "stock_locations" }],
  },
  {
    id: A.SHIPPING,
    max_right: "manage",
    keys: [{ key: "shipping_profiles" }, { key: "shipping_options" }, { key: "fulfillment_sets" }],
  },
  {
    id: A.PRICE_LISTS,
    max_right: "manage",
    keys: [{ key: "price_lists" }, { key: "price_preferences", max: "edit" }],
    requires: [editNeedsView(A.PRODUCTS)],
  },
  { id: A.PROMOTIONS, max_right: "manage", keys: [{ key: "promotions" }, { key: "campaigns" }] },
  {
    id: A.COMMISSIONS,
    max_right: "manage",
    keys: [{ key: "commission_rates" }, { key: "commission_lines", max: "view" }],
    requires: [editNeedsView(A.STORES), editNeedsView(A.CATALOG)],
  },
  {
    id: A.PAYOUTS,
    max_right: "view",
    keys: [{ key: "payouts" }, { key: "sellers.payment_details" }],
    requires: [needsView(A.STORES)],
  },
  { id: A.REVIEWS, max_right: "edit", keys: [{ key: KAYI_VENDOR_PERMISSION.REVIEWS }] },
  { id: A.PRODUCT_REPORTS, max_right: "manage", keys: [{ key: KAYI_ADMIN_PERMISSION.PRODUCT_REPORTS }] },
  { id: A.WISHLISTS, max_right: "manage", keys: [{ key: KAYI_ADMIN_PERMISSION.WISHLISTS }] },
  {
    // A reader of the shared support inbox can also answer in it.
    id: A.MESSAGES,
    min_right: "edit",
    max_right: "edit",
    keys: [{ key: KAYI_VENDOR_PERMISSION.MESSAGES }],
  },
  { id: A.REGIONS, max_right: "manage", keys: [{ key: "regions" }, { key: "tax_regions" }] },
  { id: A.REASONS, max_right: "manage", keys: [{ key: "return_reasons" }, { key: "refund_reasons" }] },
  { id: A.DASHBOARD, max_right: "view", keys: [{ key: KAYI_VENDOR_PERMISSION.DASHBOARD }] },
]

/** Every admin user holds these; the panel pages need them to load. */
export const BASE_ADMIN_PERMISSIONS: PermissionMap = {
  store: "view",
  regions: "view",
  tax_regions: "view",
  return_reasons: "view",
  refund_reasons: "view",
  sales_channels: "view",
  price_preferences: "view",
}

/** Never granted: a holder could hand itself every other right. */
export const FOUNDER_ONLY_PERMISSIONS: readonly string[] = ["users", "api_keys"]

export const ADMIN_ROLE = {
  ADMINISTRATION: "role_admin_administration",
  SUPPORT: "role_admin_support",
  CATALOG: "role_admin_catalog",
  ACCOUNTING: "role_admin_accounting",
} as const

export type AdminRole = (typeof ADMIN_ROLE)[keyof typeof ADMIN_ROLE]
export type LimitedAdminRole = Exclude<AdminRole, typeof ADMIN_ROLE.ADMINISTRATION>

export const ADMIN_ROLES: readonly AdminRole[] = Object.values(ADMIN_ROLE)

export const ADMIN_ROLE_TEMPLATES: Record<LimitedAdminRole, MemberAreaPermissions> = {
  [ADMIN_ROLE.SUPPORT]: {
    [A.STORES]: "view",
    [A.STORE_MEMBERS]: "view",
    [A.ORDERS]: "view",
    [A.RETURNS]: "edit",
    [A.CUSTOMERS]: "view",
    [A.PRODUCTS]: "view",
    [A.CATALOG]: "view",
    [A.REQUESTS]: "view",
    [A.INVENTORY]: "view",
    [A.SHIPPING]: "view",
    [A.PROMOTIONS]: "view",
    [A.REVIEWS]: "edit",
    [A.PRODUCT_REPORTS]: "edit",
    [A.MESSAGES]: "edit",
  },
  [ADMIN_ROLE.CATALOG]: {
    [A.STORES]: "view",
    [A.PRODUCTS]: "manage",
    [A.CATALOG]: "manage",
    [A.REQUESTS]: "edit",
    [A.INVENTORY]: "view",
    [A.SHIPPING]: "view",
    [A.PROMOTIONS]: "view",
    [A.REVIEWS]: "edit",
    [A.PRODUCT_REPORTS]: "manage",
    [A.WISHLISTS]: "view",
  },
  [ADMIN_ROLE.ACCOUNTING]: {
    [A.STORES]: "view",
    [A.ORDERS]: "view",
    [A.RETURNS]: "view",
    [A.REFUNDS]: "edit",
    [A.CUSTOMERS]: "view",
    [A.PRODUCTS]: "view",
    [A.CATALOG]: "view",
    [A.PRICE_LISTS]: "view",
    [A.PROMOTIONS]: "view",
    [A.COMMISSIONS]: "view",
    [A.PAYOUTS]: "view",
    [A.REGIONS]: "view",
    [A.DASHBOARD]: "view",
  },
}

/** An admin user's stored grant: a role, and its own boxes when they differ. */
export type AdminGrant = {
  role_id: AdminRole
  custom_permissions: MemberAreaPermissions | null
}

const adminCatalog = (catalog: PermissionDefinition[]): PermissionDefinition[] =>
  catalog.filter((definition) => definition.surface.includes("admin"))

export function isAdministration(
  role: AdminRole
): role is typeof ADMIN_ROLE.ADMINISTRATION {
  return role === ADMIN_ROLE.ADMINISTRATION
}

/** The founder's and secret keys' rights: everything on the admin surface. */
export function grantAllAdmin(catalog: PermissionDefinition[]): PermissionMap {
  return grantAll(adminCatalog(catalog))
}

export function resolveAdminGrant(
  grant: AdminGrant,
  catalog: PermissionDefinition[]
): PermissionMap {
  const surfaceCatalog = adminCatalog(catalog)

  if (isAdministration(grant.role_id)) {
    return grantAll(
      surfaceCatalog.filter(({ key }) => !FOUNDER_ONLY_PERMISSIONS.includes(key))
    )
  }

  return toCatalogPermissions(
    expandAreas(
      ADMIN_PERMISSION_AREAS,
      BASE_ADMIN_PERMISSIONS,
      grant.custom_permissions ?? ADMIN_ROLE_TEMPLATES[grant.role_id]
    ),
    surfaceCatalog
  )
}

/**
 * Rejects boxes on the administration role, an empty table, and anything the
 * table does not offer. Only the founder reaches the routes that call this, so
 * there is no granter whose rights could be exceeded.
 */
export function validateAdminGrant(
  grant: AdminGrant,
  catalog: PermissionDefinition[]
): AdminGrant {
  const boxes = grant.custom_permissions
  const valid =
    boxes === null ||
    (!isAdministration(grant.role_id) &&
      Object.keys(boxes).length > 0 &&
      isValidAreaGrant(
        ADMIN_PERMISSION_AREAS,
        BASE_ADMIN_PERMISSIONS,
        boxes,
        adminCatalog(catalog)
      ))

  if (!valid) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "These permissions cannot be granted to an admin user.",
      ADMIN_PERMISSIONS_INVALID_CODE
    )
  }

  return grant
}
