import "@mercurjs/core/permissions/index"
import {
  getPermission,
  getPermissionCatalog,
} from "@mercurjs/core/permissions/registry"
import { MemberAreaPermissions, PermissionActor } from "@mercurjs/types"

import "../../../permissions"
import {
  ADMIN_PERMISSION_AREAS,
  ADMIN_ROLE,
  ADMIN_ROLE_TEMPLATES,
  AdminGrant,
  AdminRole,
  BASE_ADMIN_PERMISSIONS,
  FOUNDER_ONLY_PERMISSIONS,
  resolveAdminGrant,
  validateAdminGrant,
} from "../admin-areas"
import { resolveAdminPermissions } from "../service"

const catalog = getPermissionCatalog()
const adminKeys = catalog
  .filter((definition) => definition.surface.includes("admin"))
  .map((definition) => definition.key)

const actor = (overrides: Partial<PermissionActor>): PermissionActor => ({
  actor_type: "user",
  actor_id: "user_1",
  surface: "admin",
  user_exists: true,
  user_is_founder: false,
  ...overrides,
})

const grantOf = (
  role_id: AdminRole,
  custom_permissions: MemberAreaPermissions | null = null
): AdminGrant => ({ role_id, custom_permissions })

describe("admin permission areas", () => {
  it("has the 23 approved rows", () => {
    expect(
      ADMIN_PERMISSION_AREAS.map(({ id, max_right }) => `${id}:${max_right}`)
    ).toEqual([
      "stores:edit",
      "store_approval:edit",
      "store_members:view",
      "orders:manage",
      "returns:manage",
      "refunds:edit",
      "customers:manage",
      "products:manage",
      "catalog:manage",
      "requests:edit",
      "inventory:manage",
      "shipping:manage",
      "price_lists:manage",
      "promotions:manage",
      "commissions:manage",
      "payouts:view",
      "reviews:edit",
      "product_reports:manage",
      "wishlists:manage",
      "messages:edit",
      "regions:manage",
      "reasons:manage",
      "dashboard:view",
    ])
  })

  it("only names admin catalog keys and never a founder-only one", () => {
    const keys = [
      ...ADMIN_PERMISSION_AREAS.flatMap((area) => area.keys.map(({ key }) => key)),
      ...Object.keys(BASE_ADMIN_PERMISSIONS),
    ]
    expect(keys.filter((key) => !getPermission(key)?.surface.includes("admin"))).toEqual([])
    expect(keys.filter((key) => FOUNDER_ONLY_PERMISSIONS.includes(key))).toEqual([])
  })

  it("offers every template exactly as the table would accept it", () => {
    for (const [role, boxes] of Object.entries(ADMIN_ROLE_TEMPLATES)) {
      const grant = grantOf(ADMIN_ROLE.SUPPORT, boxes)
      expect(`${role} ${validateAdminGrant(grant, catalog) === grant}`).toBe(`${role} true`)
    }
  })

  it("gives the founder and secret keys every right, the administration role all but two", () => {
    expect(
      Object.keys(resolveAdminPermissions(actor({ user_is_founder: true }), catalog, null)).sort()
    ).toEqual([...adminKeys].sort())
    expect(
      Object.keys(
        resolveAdminPermissions(actor({ actor_type: "api-key", user_exists: undefined }), catalog, null)
      )
    ).toHaveLength(adminKeys.length)
    expect(
      Object.keys(resolveAdminGrant(grantOf(ADMIN_ROLE.ADMINISTRATION), catalog)).sort()
    ).toEqual(adminKeys.filter((key) => !FOUNDER_ONLY_PERMISSIONS.includes(key)).sort())
  })

  it("gives nothing without a grant or to a deleted user", () => {
    expect(resolveAdminPermissions(actor({}), catalog, null)).toEqual({})
    expect(
      resolveAdminPermissions(
        actor({ user_exists: false }),
        catalog,
        grantOf(ADMIN_ROLE.ADMINISTRATION)
      )
    ).toEqual({})
    expect(
      resolveAdminPermissions(
        actor({ actor_type: "member" }),
        catalog,
        grantOf(ADMIN_ROLE.ADMINISTRATION)
      )
    ).toEqual({})
  })

  it("keeps money, approval and store settings away from the support team", () => {
    const rights = resolveAdminGrant(grantOf(ADMIN_ROLE.SUPPORT), catalog)
    expect(rights.orders).toBe("view")
    expect(rights["orders.returns"]).toBe("edit")
    expect(rights.messages).toBe("edit")
    expect(rights.store).toBe("view")
    for (const key of [
      "orders.refunds",
      "payments",
      "sellers.approval",
      "sellers.payment_details",
      "commission_rates",
      "payouts",
      "price_lists",
      "dashboard",
      "users",
      "api_keys",
      "notifications",
    ]) {
      expect(`${key} ${rights[key]}`).toBe(`${key} undefined`)
    }
  })

  it("rejects what the table does not offer", () => {
    const rejected: AdminGrant[] = [
      grantOf(ADMIN_ROLE.ADMINISTRATION, { orders: "view" }),
      grantOf(ADMIN_ROLE.SUPPORT, {}),
      grantOf(ADMIN_ROLE.SUPPORT, { users: "manage" }),
      grantOf(ADMIN_ROLE.SUPPORT, { dashboard: "edit" }),
      grantOf(ADMIN_ROLE.SUPPORT, { messages: "view" }),
      grantOf(ADMIN_ROLE.SUPPORT, { returns: "view" }),
      grantOf(ADMIN_ROLE.SUPPORT, { products: "edit", catalog: "view" }),
      grantOf(ADMIN_ROLE.SUPPORT, { store_approval: "edit" }),
    ]
    const accepted = rejected.filter((grant) => {
      try {
        validateAdminGrant(grant, catalog)
        return true
      } catch {
        return false
      }
    })
    expect(accepted).toEqual([])
  })

  it("holds product review only once products can be edited", () => {
    const boxes: MemberAreaPermissions = {
      products: "edit",
      catalog: "view",
      stores: "view",
      inventory: "view",
      shipping: "view",
    }
    expect(resolveAdminGrant(grantOf(ADMIN_ROLE.SUPPORT, boxes), catalog)["products.review"]).toBe("edit")
    expect(
      resolveAdminGrant(
        grantOf(ADMIN_ROLE.SUPPORT, { products: "view", catalog: "view" }),
        catalog
      )["products.review"]
    ).toBeUndefined()
  })
})
