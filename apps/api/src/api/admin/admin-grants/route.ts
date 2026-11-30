import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { PERMISSIONS_MODULE } from "@mercurjs/types"
import { resolveFounderUserId } from "@mercurjs/core/api/utils/admin-users"

import PermissionsModuleService from "../../../modules/permissions/service"
import { AdminGrantResponse } from "./types"

export type AdminGrantsResponse = {
  founder_user_id: string | null
  grants: AdminGrantResponse[]
}

/** What every admin user and pending invite may do; the founder has no row. */
export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<AdminGrantsResponse>
): Promise<void> => {
  const service = req.scope.resolve<PermissionsModuleService>(PERMISSIONS_MODULE)
  const grants = await service.listAdminUserGrants({}, { take: null })

  res.json({
    founder_user_id: await resolveFounderUserId(req.scope),
    grants: grants.map(({ user_id, invite_id, role_id, custom_permissions }) => ({
      user_id,
      invite_id,
      role_id,
      permissions: custom_permissions,
    })),
  })
}
