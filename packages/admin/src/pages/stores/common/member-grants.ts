import { createRoleGrants } from "@mercurjs/dashboard-shared"
import { SellerRole } from "@mercurjs/types/seller"

export const MEMBER_ROLE_LABEL_KEYS: Record<string, string> = {
  [SellerRole.SELLER_ADMINISTRATION]: "users.roles.administration",
  [SellerRole.INVENTORY_MANAGEMENT]: "users.roles.inventoryManagement",
  [SellerRole.ORDER_MANAGEMENT]: "users.roles.orderManagement",
  [SellerRole.ACCOUNTING]: "users.roles.accounting",
  [SellerRole.SUPPORT]: "users.roles.support",
}

/** A store's table has its own rows, named apart from the admin table's. */
export const MEMBER_AREA_LABEL_PREFIX = "stores.members.areas"

export const memberGrants = createRoleGrants(SellerRole.SELLER_ADMINISTRATION)
