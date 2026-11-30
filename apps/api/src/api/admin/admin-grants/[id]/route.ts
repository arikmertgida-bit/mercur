import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { IUserModuleService } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { ADMIN_FOUNDER_PROTECTED_CODE } from "@mercurjs/core/api/utils/admin-error-codes"
import { resolveFounderUserId } from "@mercurjs/core/api/utils/admin-users"
import { getPermissionCatalog } from "@mercurjs/core/permissions/registry"

import { validateAdminGrant } from "../../../../modules/permissions/admin-areas"
import { setAdminUserGrantWorkflow } from "../../../../workflows/admin-team/workflows/set-admin-user-grant"
import { AdminGrantResponse } from "../types"
import { AdminSetGrantType } from "../validators"

export type AdminSetGrantResponse = { grant: AdminGrantResponse }

/** Replaces an admin user's role and boxes; the founder's cannot be changed. */
export const POST = async (
  req: AuthenticatedMedusaRequest<AdminSetGrantType>,
  res: MedusaResponse<AdminSetGrantResponse>
): Promise<void> => {
  const { id } = req.params
  const { role_id, permissions } = req.validatedBody

  if ((await resolveFounderUserId(req.scope)) === id) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "The founder's account always keeps every right.",
      ADMIN_FOUNDER_PROTECTED_CODE
    )
  }

  const userModule = req.scope.resolve<IUserModuleService>(Modules.USER)
  await userModule.retrieveUser(id, { select: ["id"] })

  const grant = validateAdminGrant(
    { role_id, custom_permissions: permissions ?? null },
    getPermissionCatalog()
  )

  await setAdminUserGrantWorkflow(req.scope).run({
    input: { user_id: id, ...grant },
  })

  res.json({
    grant: {
      user_id: id,
      invite_id: null,
      role_id: grant.role_id,
      permissions: grant.custom_permissions,
    },
  })
}
