import { createInvitesWorkflow } from "@medusajs/core-flows"
import {
  createWorkflow,
  transform,
  WorkflowData,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"

import { AdminGrant } from "../../../modules/permissions/admin-areas"
import { createInviteGrantStep } from "../steps/create-invite-grant"

type InviteAdminUserInput = AdminGrant & { email: string }

export const inviteAdminUserWorkflow = createWorkflow(
  "invite-admin-user",
  (input: WorkflowData<InviteAdminUserInput>) => {
    const invites = createInvitesWorkflow.runAsStep({
      input: transform({ input }, ({ input }) => ({
        invites: [{ email: input.email }],
      })),
    })

    createInviteGrantStep(
      transform({ input, invites }, ({ input, invites }) => ({
        invite_id: invites[0].id,
        role_id: input.role_id,
        custom_permissions: input.custom_permissions,
      }))
    )

    return new WorkflowResponse(
      transform({ invites }, ({ invites }) => invites[0].id)
    )
  }
)
