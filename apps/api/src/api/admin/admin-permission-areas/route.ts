import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MemberAreaPermissions, PermissionRight } from "@mercurjs/types"

import {
  ADMIN_PERMISSION_AREAS,
  ADMIN_ROLE_TEMPLATES,
  ADMIN_ROLES,
  AdminAreaRequirement,
  AdminPermissionAreaId,
  AdminRole,
} from "../../../modules/permissions/admin-areas"

export type AdminPermissionAreasResponse = {
  areas: {
    id: AdminPermissionAreaId
    min_right: PermissionRight
    max_right: PermissionRight
    requires: AdminAreaRequirement[]
  }[]
  roles: readonly AdminRole[]
  templates: Record<string, MemberAreaPermissions>
}

/** The admin invite checkbox table and the role templates that prefill it. */
export const GET = async (
  _req: AuthenticatedMedusaRequest,
  res: MedusaResponse<AdminPermissionAreasResponse>
): Promise<void> => {
  res.json({
    areas: ADMIN_PERMISSION_AREAS.map(({ id, min_right, max_right, requires }) => ({
      id,
      min_right: min_right ?? "view",
      max_right,
      requires: requires ?? [],
    })),
    roles: ADMIN_ROLES,
    templates: ADMIN_ROLE_TEMPLATES,
  })
}
