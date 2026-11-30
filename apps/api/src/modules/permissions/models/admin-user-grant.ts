import { model } from "@medusajs/framework/utils"
import { MemberAreaPermissions } from "@mercurjs/types"

import { ADMIN_ROLES } from "../admin-areas"

/**
 * What an admin user (or, until it is accepted, an admin invite) may do. Kept
 * out of the user's metadata, which users can edit themselves.
 */
export const AdminUserGrant = model.define("admin_user_grant", {
  id: model.id({ prefix: "admgrant" }).primaryKey(),
  user_id: model.text().unique().nullable(),
  invite_id: model.text().unique().nullable(),
  role_id: model.enum([...ADMIN_ROLES]),
  custom_permissions: model.json<MemberAreaPermissions>().nullable(),
})
