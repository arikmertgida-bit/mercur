import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { PERMISSIONS_MODULE } from "@mercurjs/types"

import { AdminGrant } from "../../../modules/permissions/admin-areas"
import PermissionsModuleService from "../../../modules/permissions/service"

type SetUserGrantInput = AdminGrant & { user_id: string }
type PreviousGrant = { id: string; grant: AdminGrant | null }

/**
 * Medusa merges json columns on update, so the old boxes are cleared first;
 * otherwise every right the new grant leaves out would stay.
 */
async function writeGrant(
  service: PermissionsModuleService,
  id: string,
  grant: AdminGrant
): Promise<void> {
  await service.updateAdminUserGrants({ id, custom_permissions: null })
  await service.updateAdminUserGrants({ id, ...grant })
}

export const setUserGrantStep = createStep(
  "set-admin-user-grant-step",
  async ({ user_id, ...grant }: SetUserGrantInput, { container }) => {
    const service = container.resolve<PermissionsModuleService>(PERMISSIONS_MODULE)
    const [existing] = await service.listAdminUserGrants({ user_id }, { take: 1 })

    if (existing) {
      const previous: AdminGrant = {
        role_id: existing.role_id,
        custom_permissions: existing.custom_permissions,
      }
      await writeGrant(service, existing.id, grant)
      return new StepResponse<string, PreviousGrant>(existing.id, {
        id: existing.id,
        grant: previous,
      })
    }

    const created = await service.createAdminUserGrants({ user_id, ...grant })
    return new StepResponse<string, PreviousGrant>(created.id, {
      id: created.id,
      grant: null,
    })
  },
  async (previous: PreviousGrant | undefined, { container }) => {
    if (!previous) {
      return
    }

    const service = container.resolve<PermissionsModuleService>(PERMISSIONS_MODULE)
    if (previous.grant) {
      await writeGrant(service, previous.id, previous.grant)
    } else {
      await service.deleteAdminUserGrants(previous.id)
    }
  }
)
