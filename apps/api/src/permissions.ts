import { defineAdminRoutePermissions } from "@mercurjs/core/permissions/admin-routes"
import { defineMercurPermissions } from "@mercurjs/core/permissions/registry"

/**
 * Permissions for Kayı's own routes. Imported by api/middlewares.ts so the keys
 * join the catalog before the first request resolves anyone's rights.
 */
export const KAYI_VENDOR_PERMISSION = {
  REVIEWS: "reviews",
  MESSAGES: "messages",
  FOLLOWERS: "followers",
  DASHBOARD: "dashboard",
} as const

export const KAYI_ADMIN_PERMISSION = {
  REQUESTS: "requests",
  PRODUCT_REPORTS: "product_reports",
  WISHLISTS: "wishlists",
} as const

export const kayiVendorPermissions = defineMercurPermissions([
  { key: KAYI_VENDOR_PERMISSION.REVIEWS, group: "reviews", surface: ["admin", "vendor"], rights: ["view", "edit"] },
  { key: KAYI_VENDOR_PERMISSION.MESSAGES, group: "messages", surface: ["admin", "vendor"], rights: ["view", "edit"] },
  { key: KAYI_VENDOR_PERMISSION.FOLLOWERS, group: "followers", surface: ["vendor"], rights: ["view"] },
  { key: KAYI_VENDOR_PERMISSION.DASHBOARD, group: "dashboard", surface: ["admin", "vendor"], rights: ["view"] },
])

export const kayiAdminPermissions = defineMercurPermissions([
  { key: KAYI_ADMIN_PERMISSION.REQUESTS, group: "requests", surface: ["admin"], rights: ["view", "edit"] },
  { key: KAYI_ADMIN_PERMISSION.PRODUCT_REPORTS, group: "product-reports", surface: ["admin"], rights: ["view", "edit", "manage"] },
  { key: KAYI_ADMIN_PERMISSION.WISHLISTS, group: "wishlists", surface: ["admin"], rights: ["view", "edit", "manage"] },
])

/**
 * Every /admin route of Kayı's own must match a row here (locked by
 * api/admin/__tests__/admin-route-permissions.unit.spec.ts); routes shared
 * with Medusa (customers, invites, users, uploads) are in core's map.
 */
export const kayiAdminRoutePermissions = defineAdminRoutePermissions([
  // Reading the shared support inbox already allows answering in it.
  {
    pattern: /^\/admin\/custom\/(messenger-token|vendor-support-conversations)$/,
    key: KAYI_VENDOR_PERMISSION.MESSAGES,
    methods: { GET: "edit" },
  },
  { pattern: /^\/admin\/dashboard$/, key: KAYI_VENDOR_PERMISSION.DASHBOARD },
  { pattern: /^\/admin\/product-reports(\/|$)/, key: KAYI_ADMIN_PERMISSION.PRODUCT_REPORTS },
  { pattern: /^\/admin\/requests(\/|$)/, key: KAYI_ADMIN_PERMISSION.REQUESTS },
  {
    pattern: /^\/admin\/(reviews|review-reports|review-image-reports)(\/|$)/,
    key: KAYI_VENDOR_PERMISSION.REVIEWS,
  },
  { pattern: /^\/admin\/wishlist(\/|$)/, key: KAYI_ADMIN_PERMISSION.WISHLISTS },
  { pattern: /^\/admin\/member-permission-areas$/, key: "members" },
  { pattern: /^\/admin\/admin-(permission-areas|grants|invites)(\/|$)/, key: "users" },
])
