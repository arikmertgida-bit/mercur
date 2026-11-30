import { z } from "zod"

import {
  AdminAreaPermissionsSchema,
  AdminRoleSchema,
} from "../../../modules/permissions/admin-grants"

export type AdminSetGrantType = z.infer<typeof AdminSetGrant>
export const AdminSetGrant = z
  .object({
    role_id: AdminRoleSchema,
    permissions: AdminAreaPermissionsSchema.nullish(),
  })
  .strict()
