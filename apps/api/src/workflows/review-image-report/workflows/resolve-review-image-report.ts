import {
  WorkflowResponse,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"

import {
  ResolveReviewImageReportInput,
  resolveReviewImageReportStep,
} from "../steps/resolve-review-image-report"

export const resolveReviewImageReportWorkflow = createWorkflow(
  {
    name: "resolve-review-image-report",
  },
  function (input: ResolveReviewImageReportInput) {
    const result = resolveReviewImageReportStep(input)
    return new WorkflowResponse(result)
  }
)
