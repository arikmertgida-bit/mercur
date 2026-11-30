import { acceptInviteWorkflow } from "@medusajs/core-flows"
import {
  createWorkflow,
  transform,
  WorkflowData,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"

import { claimInviteGrantStep } from "../steps/claim-invite-grant"

type AcceptAdminInviteInput = {
  invite_id: string
  invite_token: string
  auth_identity_id: string
  user: {
    email: string
    first_name?: string | null
    last_name?: string | null
  }
}

/** Medusa's invite acceptance, with the invite's grant handed to the new user. */
export const acceptAdminInviteWorkflow = createWorkflow(
  "accept-admin-invite",
  (input: WorkflowData<AcceptAdminInviteInput>) => {
    const users = acceptInviteWorkflow.runAsStep({
      input: transform({ input }, ({ input }) => ({
        invite_token: input.invite_token,
        auth_identity_id: input.auth_identity_id,
        user: input.user,
      })),
    })

    claimInviteGrantStep(
      transform({ input, users }, ({ input, users }) => ({
        invite_id: input.invite_id,
        user_id: users[0].id,
      }))
    )

    return new WorkflowResponse(users)
  }
)
