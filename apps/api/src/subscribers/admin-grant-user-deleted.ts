import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { UserWorkflowEvents } from "@medusajs/framework/utils"
import { PERMISSIONS_MODULE } from "@mercurjs/types"

import { getCatchMessage } from "../lib/errors"
import { resolveKayiLogger } from "../lib/logger"
import PermissionsModuleService from "../modules/permissions/service"

/**
 * Drops the grant of a deleted admin user. Until then the grant is harmless:
 * the resolver gives a deleted user's session nothing.
 */
export default async function adminGrantUserDeletedSubscriber({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>): Promise<void> {
  const logger = resolveKayiLogger(container)

  try {
    const service = container.resolve<PermissionsModuleService>(PERMISSIONS_MODULE)
    await service.deleteAdminUserGrants({ user_id: data.id })
  } catch (err) {
    const message = getCatchMessage(
      err instanceof Error ? err : typeof err === "string" ? err : null
    )
    logger.warn(`[admin-grant-user-deleted] cleanup failed: ${message}`)
  }
}

export const config: SubscriberConfig = {
  event: UserWorkflowEvents.DELETED,
}
