import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { PERMISSIONS_MODULE } from "@mercurjs/types"

import { AdminGrant } from "../../../modules/permissions/admin-areas"
import PermissionsModuleService from "../../../modules/permissions/service"

type CreateInviteGrantInput = AdminGrant & { invite_id: string }

export const createInviteGrantStep = createStep(
  "create-admin-invite-grant",
  async (input: CreateInviteGrantInput, { container }) => {
    const service = container.resolve<PermissionsModuleService>(PERMISSIONS_MODULE)
    const grant = await service.createAdminUserGrants(input)

    return new StepResponse(grant.id, grant.id)
  },
  async (id: string | undefined, { container }) => {
    if (!id) {
      return
    }

    const service = container.resolve<PermissionsModuleService>(PERMISSIONS_MODULE)
    await service.deleteAdminUserGrants(id)
  }
)
