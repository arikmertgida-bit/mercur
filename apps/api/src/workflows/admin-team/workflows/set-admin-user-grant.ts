import {
  createWorkflow,
  WorkflowData,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"

import { AdminGrant } from "../../../modules/permissions/admin-areas"
import { setUserGrantStep } from "../steps/set-user-grant"

type SetAdminUserGrantInput = AdminGrant & { user_id: string }

export const setAdminUserGrantWorkflow = createWorkflow(
  "set-admin-user-grant",
  (input: WorkflowData<SetAdminUserGrantInput>) =>
    new WorkflowResponse(setUserGrantStep(input))
)
