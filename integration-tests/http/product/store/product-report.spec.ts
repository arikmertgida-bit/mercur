import { IProductModuleService, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { PRODUCT_REPORT_MODULE } from "@acme/api/src/modules/product-reports"
import type ProductReportService from "@acme/api/src/modules/product-reports/service"

import {
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../helpers/create-admin-user"
import { createCustomerUser } from "../../../helpers/create-customer-user"

jest.setTimeout(50000)

type StoreHeaders = { headers: Record<string, string> }

// The product page's "Report listing" form: a logged-in customer reports a
// listing once; while that report waits for the admin, the same customer gets
// 409 (the form shows "already reported") instead of piling up duplicates in
// /product-reports.
medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api }) => {
    describe("Store - Product reports", () => {
      let appContainer: MedusaContainer
      let storeHeaders: StoreHeaders
      let publishableKey: string
      let productId: string

      beforeAll(() => {
        appContainer = getContainer()
      })

      beforeEach(async () => {
        const customer = await createCustomerUser(appContainer, {
          email: "reporter@test.com",
        })
        publishableKey = await generatePublishableKey(appContainer)
        storeHeaders = {
          headers: {
            ...generateStoreHeaders({ publishableKey }).headers,
            ...customer.headers.headers,
          },
        }
        const product = await appContainer
          .resolve<IProductModuleService>(Modules.PRODUCT)
          .createProducts({ title: "Reported listing", status: "published" })
        productId = product.id
      })

      const report = (headers: StoreHeaders, id = productId) =>
        api
          .post(
            `/store/product-reports/${id}/report`,
            { reason: "counterfeit_trademark", comment: "Looks fake" },
            headers
          )
          .catch((e) => e.response)

      it("records a customer's report", async () => {
        const response = await report(storeHeaders)
        expect(response.status).toEqual(201)

        const reports = await appContainer
          .resolve<ProductReportService>(PRODUCT_REPORT_MODULE)
          .listProductReports({ product_id: productId })
        expect(reports).toHaveLength(1)
        expect(reports[0].status).toEqual("pending")
      })

      it("answers 409 to a second report while the first is pending", async () => {
        await report(storeHeaders)
        const again = await report(storeHeaders)
        expect(again.status).toEqual(409)

        const reports = await appContainer
          .resolve<ProductReportService>(PRODUCT_REPORT_MODULE)
          .listProductReports({ product_id: productId })
        expect(reports).toHaveLength(1)
      })

      it("accepts a new report once the admin has answered the first", async () => {
        await report(storeHeaders)
        const service = appContainer.resolve<ProductReportService>(PRODUCT_REPORT_MODULE)
        const [first] = await service.listProductReports({ product_id: productId })
        await service.updateProductReports({ id: first.id, status: "dismissed" })

        const again = await report(storeHeaders)
        expect(again.status).toEqual(201)
      })

      it("requires a login", async () => {
        const response = await report({
          headers: generateStoreHeaders({ publishableKey }).headers,
        })
        expect(response.status).toEqual(401)
      })

      it("answers 404 for an unknown product", async () => {
        const response = await report(storeHeaders, "prod_missing")
        expect(response.status).toEqual(404)
      })
    })
  },
})
