import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { resolveKayiLogger } from "../../../../../lib/logger"
import { ADMIN_SYSTEM_ID, notifyMessengerUser } from "../../../../../lib/messenger"
import { REVIEW_NOTIFICATION_TYPE } from "../../../../../lib/review-events"
import {
  NOTIFICATION_MESSAGES,
  resolveCustomerNotificationLanguage,
} from "../../../../../lib/messenger-notification-i18n"
import { REVIEW_IMAGE_REPORT_MODULE } from "../../../../../modules/review-image-reports"
import ReviewImageReportService from "../../../../../modules/review-image-reports/service"
import { resolveReviewImageReportWorkflow } from "../../../../../workflows/review-image-report/workflows/resolve-review-image-report"
import { AdminResolveReviewImageReportType } from "../../validators"

export type AdminResolveReviewImageReportResponse = {
  success: boolean
  action: "hide" | "publish"
}

export const POST = async (
  req: AuthenticatedMedusaRequest<AdminResolveReviewImageReportType>,
  res: MedusaResponse<AdminResolveReviewImageReportResponse>
) => {
  const reportService = req.scope.resolve<ReviewImageReportService>(
    REVIEW_IMAGE_REPORT_MODULE
  )

  const [report] = await reportService.listReviewImageReports({ id: req.params.id })
  if (!report) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Review image report with id ${req.params.id} was not found`
    )
  }

  if (report.status !== "pending") {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Review image report with id ${req.params.id} was already resolved`
    )
  }

  const { action } = req.validatedBody

  const { result } = await resolveReviewImageReportWorkflow(req.scope).run({
    input: {
      image_id: report.review_image_id,
      action,
    },
  })

  const reporterIds = result.reporter_ids.filter((id) => id !== "anonymous")
  // Every reporter of the photo hears the outcome; a failed message is logged
  // and never undoes the decision already saved.
  await Promise.all(
    reporterIds.map((customerId) => notifyReporter(req, customerId, action))
  )

  res.json({ success: true, action })
}

const notifyReporter = async (
  req: AuthenticatedMedusaRequest<AdminResolveReviewImageReportType>,
  customerId: string,
  action: "hide" | "publish"
): Promise<void> => {
  const logger = resolveKayiLogger(req.scope)
  try {
    const language = await resolveCustomerNotificationLanguage(req.scope, customerId)
    const messages = NOTIFICATION_MESSAGES[language]
    const message =
      action === "hide"
        ? messages.review.imageHiddenPreview
        : messages.review.imagePublishedPreview

    const notified = await notifyMessengerUser({
      targetUserId: customerId,
      targetUserType: "CUSTOMER",
      senderName: "Kayı.com",
      preview: message,
      sourceUserId: ADMIN_SYSTEM_ID,
      sourceUserType: "ADMIN",
      subject: messages.review.imageReportResolvedSubject,
      conversationType: "ADMIN_SUPPORT",
      notificationType: REVIEW_NOTIFICATION_TYPE,
      metadata: { notification_type: REVIEW_NOTIFICATION_TYPE },
    })
    if (!notified) {
      logger.warn(
        `[review-image-reports/resolve] Messenger notification was not accepted for report ${req.params.id}, customer ${customerId}`
      )
    }
  } catch (error) {
    logger.error(
      `[review-image-reports/resolve] Messenger notification failed for report ${req.params.id}, customer ${customerId}: ${error instanceof Error ? error.message : String(error)}`
    )
  }
}
