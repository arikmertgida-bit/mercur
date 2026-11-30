import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { PERMISSIONS_MODULE } from "@mercurjs/types"

import PermissionsModuleService from "../../../modules/permissions/service"

type ClaimInviteGrantInput = { invite_id: string; user_id: string }
type ClaimedGrant = { id: string; invite_id: string }

/** Moves the invite's grant to the user who accepted it; no grant, no rights. */
export const claimInviteGrantStep = createStep(
  "claim-admin-invite-grant",
  async ({ invite_id, user_id }: ClaimInviteGrantInput, { container }) => {
    const service = container.resolve<PermissionsModuleService>(PERMISSIONS_MODULE)
    const [grant] = await service.listAdminUserGrants({ invite_id }, { take: 1 })

    if (!grant) {
      return new StepResponse<string | null, ClaimedGrant | null>(null, null)
    }

    await service.updateAdminUserGrants({ id: grant.id, user_id, invite_id: null })

    return new StepResponse<string | null, ClaimedGrant | null>(grant.id, {
      id: grant.id,
      invite_id,
    })
  },
  async (claimed: ClaimedGrant | null | undefined, { container }) => {
    if (!claimed) {
      return
    }

    const service = container.resolve<PermissionsModuleService>(PERMISSIONS_MODULE)
    await service.updateAdminUserGrants({ ...claimed, user_id: null })
  }
)
