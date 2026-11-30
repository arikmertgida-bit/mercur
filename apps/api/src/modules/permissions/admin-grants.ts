import { MemberAreaPermissions, PERMISSION_RIGHTS } from "@mercurjs/types"
import { z } from "zod"

import { ADMIN_ROLE, AdminGrant } from "./admin-areas"

export const AdminRoleSchema = z.nativeEnum(ADMIN_ROLE)

export const AdminAreaPermissionsSchema = z.record(
  z.string(),
  z.enum(PERMISSION_RIGHTS)
)

const AdminGrantSchema = z.object({
  role_id: AdminRoleSchema,
  custom_permissions: AdminAreaPermissionsSchema.nullable(),
})

type StoredGrant = {
  role_id: string
  custom_permissions: MemberAreaPermissions | null
}

/** A stored row this version cannot read grants nothing. */
export function parseAdminGrant(row: StoredGrant): AdminGrant | null {
  const parsed = AdminGrantSchema.safeParse(row)
  return parsed.success ? parsed.data : null
}
