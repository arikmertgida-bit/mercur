import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { InviteWorkflowEvents } from "@medusajs/framework/utils"
import { PERMISSIONS_MODULE } from "@mercurjs/types"

import { getCatchMessage } from "../lib/errors"
import { resolveKayiLogger } from "../lib/logger"
import PermissionsModuleService from "../modules/permissions/service"

/** Drops the grant of a withdrawn admin invite; an accepted one was claimed. */
export default async function adminGrantInviteDeletedSubscriber({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>): Promise<void> {
  const logger = resolveKayiLogger(container)

  try {
    const service = container.resolve<PermissionsModuleService>(PERMISSIONS_MODULE)
    await service.deleteAdminUserGrants({ invite_id: data.id })
  } catch (err) {
    const message = getCatchMessage(
      err instanceof Error ? err : typeof err === "string" ? err : null
    )
    logger.warn(`[admin-grant-invite-deleted] cleanup failed: ${message}`)
  }
}

export const config: SubscriberConfig = {
  event: InviteWorkflowEvents.DELETED,
}
