import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { REVIEW_IMAGE_MODULE } from "@acme/api/src/modules/review-images"
import type ReviewImageService from "@acme/api/src/modules/review-images/service"
import { REVIEW_IMAGE_REPORT_MODULE } from "@acme/api/src/modules/review-image-reports"
import type ReviewImageReportService from "@acme/api/src/modules/review-image-reports/service"

import { adminHeaders, createAdminUser } from "../../../helpers/create-admin-user"

jest.setTimeout(50000)

// A customer's report hides a review photo at once; the admin then removes it
// for good ("hide") or puts it back ("publish") from /reported-images, and the
// reporter is told the outcome in messenger. Two customers can report the same
// photo before it disappears from their open pages: one decision answers every
// pending report of that photo.
const seedReportedImage = async (
  container: MedusaContainer,
  reporters: ReadonlyArray<string>
): Promise<{ imageId: string; reportIds: string[] }> => {
  const images = container.resolve<ReviewImageService>(REVIEW_IMAGE_MODULE)
  const reports = container.resolve<ReviewImageReportService>(REVIEW_IMAGE_REPORT_MODULE)

  const image = await images.createReviewImages({
    review_id: "rev_test",
    url: "http://localhost:9002/kayi-media/customer-cus_owner--photo.jpg",
    is_hidden: true,
  })
  const created = await reports.createReviewImageReports(
    reporters.map((customer_id) => ({
      review_image_id: image.id,
      customer_id,
      reason: "inappropriate",
      status: "pending" as const,
    }))
  )

  return { imageId: image.id, reportIds: created.map((report) => report.id) }
}

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Admin - Review image reports", () => {
      let appContainer: MedusaContainer

      beforeAll(async () => {
        appContainer = getContainer()
      })

      beforeEach(async () => {
        await createAdminUser(dbConnection, adminHeaders, appContainer)
      })

      const reportsOf = async (imageId: string) => {
        const reports = appContainer.resolve<ReviewImageReportService>(
          REVIEW_IMAGE_REPORT_MODULE
        )
        return reports.listReviewImageReports({ review_image_id: imageId })
      }

      it("removing a photo answers every pending report of it", async () => {
        const { imageId, reportIds } = await seedReportedImage(appContainer, [
          "cus_first",
          "cus_second",
        ])

        const response = await api.post(
          `/admin/review-image-reports/${reportIds[0]}/resolve`,
          { action: "hide" },
          adminHeaders
        )
        expect(response.status).toEqual(200)

        const reports = await reportsOf(imageId)
        expect(reports).toHaveLength(2)
        for (const report of reports) {
          expect(report.status).toEqual("resolved")
          expect(report.action_taken).toEqual("hidden")
        }

        const images = appContainer.resolve<ReviewImageService>(REVIEW_IMAGE_MODULE)
        expect(await images.listReviewImages({ id: imageId })).toHaveLength(0)
      })

      it("republishing a photo answers every pending report of it", async () => {
        const { imageId, reportIds } = await seedReportedImage(appContainer, [
          "cus_first",
          "cus_second",
        ])

        const response = await api.post(
          `/admin/review-image-reports/${reportIds[1]}/resolve`,
          { action: "publish" },
          adminHeaders
        )
        expect(response.status).toEqual(200)

        const reports = await reportsOf(imageId)
        for (const report of reports) {
          expect(report.status).toEqual("resolved")
          expect(report.action_taken).toEqual("published")
        }

        const images = appContainer.resolve<ReviewImageService>(REVIEW_IMAGE_MODULE)
        const [image] = await images.listReviewImages({ id: imageId })
        expect(image.is_hidden).toEqual(false)
      })

      it("refuses to decide an already answered report again", async () => {
        const { reportIds } = await seedReportedImage(appContainer, ["cus_first"])

        await api.post(
          `/admin/review-image-reports/${reportIds[0]}/resolve`,
          { action: "hide" },
          adminHeaders
        )
        const again = await api
          .post(
            `/admin/review-image-reports/${reportIds[0]}/resolve`,
            { action: "publish" },
            adminHeaders
          )
          .catch((e) => e.response)

        expect(again.status).toEqual(400)
      })

      it("answers a report whose photo was already deleted with its review", async () => {
        const { imageId, reportIds } = await seedReportedImage(appContainer, ["cus_first"])
        const images = appContainer.resolve<ReviewImageService>(REVIEW_IMAGE_MODULE)
        await images.deleteReviewImages([imageId])

        const response = await api.post(
          `/admin/review-image-reports/${reportIds[0]}/resolve`,
          { action: "hide" },
          adminHeaders
        )
        expect(response.status).toEqual(200)

        const [report] = await reportsOf(imageId)
        expect(report.status).toEqual("resolved")
        expect(report.action_taken).toEqual("hidden")
      })

      it("answers 404 for an unknown report", async () => {
        const response = await api
          .post(
            "/admin/review-image-reports/rir_missing/resolve",
            { action: "hide" },
            adminHeaders
          )
          .catch((e) => e.response)

        expect(response.status).toEqual(404)
      })
    })
  },
})
