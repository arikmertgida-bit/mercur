import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { REVIEW_IMAGE_REPORT_MODULE } from "../../../modules/review-image-reports"
import type {
  ReviewImageReportAction,
  ReviewImageReportStatus,
} from "../../../modules/review-image-reports/constants"
import ReviewImageReportService from "../../../modules/review-image-reports/service"
import ReviewImageService from "../../../modules/review-images/service"
import { REVIEW_IMAGE_MODULE } from "../../../modules/review-images"

export type ResolveReviewImageReportInput = {
  image_id: string
  action: "hide" | "publish"
}

export type ResolveReviewImageReportOutput = {
  action: "hide" | "publish"
  /** Every customer whose pending report of the image this decision answered. */
  reporter_ids: string[]
}

type PreviousReport = {
  id: string
  status: ReviewImageReportStatus
  action_taken: ReviewImageReportAction | null
}

type ResolveReviewImageReportCompensateInput = {
  image_id: string
  action: "hide" | "publish"
  /** null when the image was already gone (deleted with its review). */
  previous_is_hidden: boolean | null
  previous_reports: PreviousReport[]
}

const ACTION_TAKEN: Record<"hide" | "publish", ReviewImageReportAction> = {
  hide: "hidden",
  publish: "published",
}

// Two customers can report the same photo before it disappears from their
// open pages, so one admin decision answers every pending report of the image.
export const resolveReviewImageReportStep = createStep(
  "resolve-review-image-report",
  async (input: ResolveReviewImageReportInput, { container }) => {
    const reportService = container.resolve<ReviewImageReportService>(
      REVIEW_IMAGE_REPORT_MODULE
    )
    const reviewImageService = container.resolve<ReviewImageService>(
      REVIEW_IMAGE_MODULE
    )

    const pending = await reportService.listReviewImageReports({
      review_image_id: input.image_id,
      status: "pending",
    })
    const [image] = await reviewImageService.listReviewImages({ id: input.image_id })

    if (image) {
      if (input.action === "hide") {
        await reviewImageService.deleteReviewImages([image.id])
      } else {
        await reviewImageService.updateReviewImages({ id: image.id, is_hidden: false })
      }
    }

    if (pending.length > 0) {
      await reportService.updateReviewImageReports(
        pending.map((report) => ({
          id: report.id,
          status: "resolved" as const,
          action_taken: ACTION_TAKEN[input.action],
        }))
      )
    }

    const output: ResolveReviewImageReportOutput = {
      action: input.action,
      reporter_ids: [...new Set(pending.map((report) => report.customer_id))],
    }
    const compensation: ResolveReviewImageReportCompensateInput = {
      image_id: input.image_id,
      action: input.action,
      previous_is_hidden: image ? image.is_hidden : null,
      previous_reports: pending.map((report) => ({
        id: report.id,
        status: report.status,
        action_taken: report.action_taken ?? null,
      })),
    }

    return new StepResponse(output, compensation)
  },
  async (
    compensateInput: ResolveReviewImageReportCompensateInput | undefined,
    { container }
  ) => {
    if (!compensateInput) {
      return
    }

    const reportService = container.resolve<ReviewImageReportService>(
      REVIEW_IMAGE_REPORT_MODULE
    )
    const reviewImageService = container.resolve<ReviewImageService>(
      REVIEW_IMAGE_MODULE
    )
    const { image_id, action, previous_is_hidden, previous_reports } = compensateInput

    if (previous_is_hidden !== null) {
      if (action === "hide") {
        await reviewImageService.restoreReviewImages([image_id])
      } else {
        await reviewImageService.updateReviewImages({
          id: image_id,
          is_hidden: previous_is_hidden,
        })
      }
    }

    if (previous_reports.length > 0) {
      await reportService.updateReviewImageReports(previous_reports)
    }
  }
)
