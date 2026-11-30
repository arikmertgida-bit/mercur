import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { hasPermission } from "@mercurjs/core/api/utils/permissions-middleware"

import { resolveAdminSupportUserId } from "../../../../lib/admin-support-contact"
import {
  MessengerActorType,
  signMessengerToken,
} from "../../../../lib/messenger-token"

/**
 * GET /admin/custom/messenger-token
 *
 * Returns a short-lived messenger token for the shared support inbox: every
 * admin user with the messages right acts as the platform's one support
 * identity. Signed for the messenger only (see lib/messenger-token), so it is
 * not an admin session for Medusa. Message filter rules stay with full admins.
 *
 * Throws instead of hand-rolling `res.json({ error })` so the response goes
 * through `adminAwareErrorHandler` (apps/api/src/lib/admin-error-i18n) and
 * comes back in the admin's selected panel language.
 */
type MessengerTokenResponse = { token: string }

export async function GET(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse<MessengerTokenResponse>
): Promise<void> {
  const actorId = req.auth_context?.actor_id

  if (!actorId) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "Authenticated actor not found"
    )
  }

  const supportUserId = await resolveAdminSupportUserId(req.scope)

  if (!supportUserId) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Admin user not found")
  }

  const token = signMessengerToken(
    supportUserId,
    MessengerActorType.USER,
    "8h",
    hasPermission(req, "store", "edit")
  )

  res.json({ token })
}
