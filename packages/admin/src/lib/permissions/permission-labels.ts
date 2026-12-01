import {
  PERMISSION_RIGHT_RANK,
  type PermissionRight,
} from "@mercurjs/types/permissions"

/**
 * Which row of the admin invite table a permission key belongs to, and the
 * highest right that row can grant for it. Mirrors `ADMIN_PERMISSION_AREAS`
 * in apps/api (admin-areas.ts); its unit test fails when the two drift.
 */
export const PERMISSION_KEY_AREAS: Record<string, { area: string; max: PermissionRight }> = {
  sellers: { area: "stores", max: "edit" },
  "sellers.approval": { area: "store_approval", max: "edit" },
  "sellers.premium": { area: "store_approval", max: "edit" },
  members: { area: "store_members", max: "view" },
  "members.invites": { area: "store_members", max: "view" },
  orders: { area: "orders", max: "manage" },
  "orders.edits": { area: "orders", max: "manage" },
  order_groups: { area: "orders", max: "view" },
  "orders.returns": { area: "returns", max: "manage" },
  "orders.refunds": { area: "refunds", max: "edit" },
  payments: { area: "refunds", max: "edit" },
  customers: { area: "customers", max: "manage" },
  customer_groups: { area: "customers", max: "manage" },
  products: { area: "products", max: "manage" },
  "products.review": { area: "products", max: "edit" },
  product_changes: { area: "products", max: "edit" },
  product_attributes: { area: "products", max: "manage" },
  product_categories: { area: "catalog", max: "manage" },
  product_collections: { area: "catalog", max: "manage" },
  product_types: { area: "catalog", max: "manage" },
  product_tags: { area: "catalog", max: "manage" },
  requests: { area: "requests", max: "edit" },
  inventory_items: { area: "inventory", max: "manage" },
  reservations: { area: "inventory", max: "manage" },
  stock_locations: { area: "inventory", max: "manage" },
  shipping_profiles: { area: "shipping", max: "manage" },
  shipping_options: { area: "shipping", max: "manage" },
  fulfillment_sets: { area: "shipping", max: "manage" },
  price_lists: { area: "price_lists", max: "manage" },
  price_preferences: { area: "price_lists", max: "edit" },
  promotions: { area: "promotions", max: "manage" },
  campaigns: { area: "promotions", max: "manage" },
  commission_rates: { area: "commissions", max: "manage" },
  commission_lines: { area: "commissions", max: "view" },
  payouts: { area: "payouts", max: "view" },
  "sellers.payment_details": { area: "payouts", max: "view" },
  reviews: { area: "reviews", max: "edit" },
  product_reports: { area: "product_reports", max: "manage" },
  wishlists: { area: "wishlists", max: "manage" },
  messages: { area: "messages", max: "edit" },
  regions: { area: "regions", max: "manage" },
  tax_regions: { area: "regions", max: "manage" },
  return_reasons: { area: "reasons", max: "manage" },
  refund_reasons: { area: "reasons", max: "manage" },
  dashboard: { area: "dashboard", max: "view" },
}

/** Keys outside the table: the marketplace's own settings. */
export const PERMISSION_KEY_OTHER_LABELS: Record<string, string> = {
  store: "marketplace",
  sales_channels: "salesChannels",
}

/** Keys only the founder holds. */
export const FOUNDER_ONLY_KEY_LABELS: Record<string, string> = {
  users: "users",
  api_keys: "apiKeys",
}

/** Who can be given the right: a checked box, administration, or nobody else. */
export type PermissionLabelHolder = "area" | "administration" | "founder"

export type PermissionLabel = {
  labelKey: string
  right: PermissionRight
  holder: PermissionLabelHolder
}

/** How the access-denied page names a required `key:right`, or `null` if unknown. */
export const describePermissionKey = (
  key: string,
  right: PermissionRight
): PermissionLabel | null => {
  const area = PERMISSION_KEY_AREAS[key]
  if (area) {
    return {
      labelKey: `users.permissions.areas.${area.area}`,
      right,
      holder:
        PERMISSION_RIGHT_RANK[right] > PERMISSION_RIGHT_RANK[area.max]
          ? "administration"
          : "area",
    }
  }

  const founderOnly = FOUNDER_ONLY_KEY_LABELS[key]
  if (founderOnly) {
    return {
      labelKey: `users.permissions.otherAreas.${founderOnly}`,
      right,
      holder: "founder",
    }
  }

  const other = PERMISSION_KEY_OTHER_LABELS[key]
  if (other) {
    return {
      labelKey: `users.permissions.otherAreas.${other}`,
      right,
      holder: right === "view" ? "area" : "administration",
    }
  }

  return null
}
