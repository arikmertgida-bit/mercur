import {
  IPermissionResolver,
  MemberAreaPermissions,
  PermissionActor,
  PermissionDefinition,
  PermissionMap,
  SellerRole,
  ValidateMemberPermissionsInput,
} from "@mercurjs/types"
import { MedusaService } from "@medusajs/framework/utils"
import { grantAll } from "@mercurjs/core/permissions/registry"

import { AdminGrant, grantAllAdmin, resolveAdminGrant } from "./admin-areas"
import { parseAdminGrant } from "./admin-grants"
import {
  expandMemberAreas,
  validateMemberAreaPermissions,
} from "./member-areas"
import { AdminUserGrant } from "./models/admin-user-grant"
import { toCatalogPermissions } from "./permission-areas"
import { isLimitedSellerRole, SELLER_ROLE_PERMISSIONS } from "./role-permissions"

const ADMIN_USER_ACTOR_TYPE = "user"
const API_KEY_ACTOR_TYPE = "api-key"
const VENDOR_ACTOR_TYPE = "member"

/**
 * The founder and secret API keys (which only the founder can create) hold
 * every admin right. Any other admin user holds its stored grant; a user
 * without one, or a deleted user's session, gets nothing.
 */
export function resolveAdminPermissions(
  actor: PermissionActor,
  catalog: PermissionDefinition[],
  grant: AdminGrant | null
): PermissionMap {
  if (
    actor.actor_type === API_KEY_ACTOR_TYPE ||
    (actor.actor_type === ADMIN_USER_ACTOR_TYPE && actor.user_is_founder)
  ) {
    return grantAllAdmin(catalog)
  }

  return actor.actor_type === ADMIN_USER_ACTOR_TYPE && actor.user_exists && grant
    ? resolveAdminGrant(grant, catalog)
    : {}
}

/**
 * A seller's owner and administration members get every vendor right. Other
 * members get the grant their inviter checked (custom_permissions) or, without
 * one, their role row from SELLER_ROLE_PERMISSIONS. Anything unknown gets
 * nothing.
 */
export function resolveMemberPermissions(
  actor: PermissionActor,
  catalog: PermissionDefinition[]
): PermissionMap {
  if (actor.actor_type !== VENDOR_ACTOR_TYPE || !actor.seller_member_id) {
    return {}
  }

  const vendorCatalog = catalog.filter((definition) =>
    definition.surface.includes("vendor")
  )

  if (
    actor.seller_member_is_owner ||
    actor.seller_member_role_id === SellerRole.SELLER_ADMINISTRATION
  ) {
    return grantAll(vendorCatalog)
  }

  const role = actor.seller_member_role_id
  if (!role || !isLimitedSellerRole(role)) {
    return {}
  }

  const rolePermissions = actor.seller_member_permissions
    ? expandMemberAreas(actor.seller_member_permissions)
    : SELLER_ROLE_PERMISSIONS[role]
  return toCatalogPermissions(rolePermissions, vendorCatalog)
}

class PermissionsModuleService
  extends MedusaService({ AdminUserGrant })
  implements IPermissionResolver
{
  async resolvePermissions(
    actor: PermissionActor,
    catalog: PermissionDefinition[]
  ): Promise<PermissionMap> {
    if (actor.surface === "vendor") {
      return resolveMemberPermissions(actor, catalog)
    }

    const needsGrant = actor.user_exists && !actor.user_is_founder
    const grant = needsGrant ? await this.retrieveUserGrant(actor.actor_id) : null

    return resolveAdminPermissions(actor, catalog, grant)
  }

  async retrieveUserGrant(userId: string): Promise<AdminGrant | null> {
    const [row] = await this.listAdminUserGrants({ user_id: userId }, { take: 1 })
    return row ? parseAdminGrant(row) : null
  }

  validateMemberPermissions({
    permissions,
    granted,
    catalog,
  }: ValidateMemberPermissionsInput): MemberAreaPermissions {
    return validateMemberAreaPermissions(permissions, granted, catalog)
  }
}

export default PermissionsModuleService
