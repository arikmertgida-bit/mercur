import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getPermissionCatalog } from "@mercurjs/core/permissions/registry"

import { validateAdminGrant } from "../../../modules/permissions/admin-areas"
import { inviteAdminUserWorkflow } from "../../../workflows/admin-team/workflows/invite-admin-user"
import { AdminGrantResponse } from "../admin-grants/types"
import { AdminInviteUserType } from "./validators"

export type AdminInviteUserResponse = {
  invite: { id: string; email: string }
  grant: AdminGrantResponse
}

/** Invites an admin user with the rights the founder checked. */
export const POST = async (
  req: AuthenticatedMedusaRequest<AdminInviteUserType>,
  res: MedusaResponse<AdminInviteUserResponse>
): Promise<void> => {
  const { email, role_id, permissions } = req.validatedBody
  const grant = validateAdminGrant(
    { role_id, custom_permissions: permissions ?? null },
    getPermissionCatalog()
  )

  const { result: inviteId } = await inviteAdminUserWorkflow(req.scope).run({
    input: { email, ...grant },
  })

  res.json({
    invite: { id: inviteId, email },
    grant: {
      user_id: null,
      invite_id: inviteId,
      role_id: grant.role_id,
      permissions: grant.custom_permissions,
    },
  })
}
