import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { HttpTypes, InviteDTO, IUserModuleService, UserDTO } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { ADMIN_INVITE_EMAIL_MISMATCH_CODE } from "@mercurjs/core/api/utils/admin-error-codes"

import { acceptAdminInviteWorkflow } from "../../../../workflows/admin-team/workflows/accept-admin-invite"

export const AUTHENTICATE = false

export type AdminInviteAcceptResponse = { user: UserDTO }

async function readInvite(
  userModule: IUserModuleService,
  token: string
): Promise<InviteDTO> {
  try {
    return await userModule.validateInviteToken(token)
  } catch {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Unauthorized")
  }
}

/**
 * Overrides Medusa's route: the invite's grant moves to the new user in the
 * same workflow, and only the invited e-mail can be registered.
 */
export const POST = async (
  req: AuthenticatedMedusaRequest<HttpTypes.AdminAcceptInvite>,
  res: MedusaResponse<AdminInviteAcceptResponse>
): Promise<void> => {
  const { actor_id: actorId, auth_identity_id: authIdentityId } = req.auth_context

  if (actorId || !authIdentityId) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "The user is already authenticated and cannot accept an invite."
    )
  }

  const token = String(req.filterableFields.token)
  const userModule = req.scope.resolve<IUserModuleService>(Modules.USER)
  const invite = await readInvite(userModule, token)
  const { email, first_name, last_name } = req.validatedBody

  if (email && email.trim().toLowerCase() !== invite.email.toLowerCase()) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Only the invited e-mail address can accept this invite.",
      ADMIN_INVITE_EMAIL_MISMATCH_CODE
    )
  }

  const {
    result: [user],
  } = await acceptAdminInviteWorkflow(req.scope).run({
    input: {
      invite_id: invite.id,
      invite_token: token,
      auth_identity_id: authIdentityId,
      user: { email: invite.email, first_name, last_name },
    },
  })

  res.status(200).json({ user })
}
