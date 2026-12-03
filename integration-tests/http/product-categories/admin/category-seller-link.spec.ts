import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { IProductModuleService, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import {
  adminHeaders,
  createAdminUser,
} from "../../../helpers/create-admin-user"
import { createSellerUser } from "../../../helpers/create-seller-user"

jest.setTimeout(60000)

/**
 * Categories are not restricted per store: every store may use every visible
 * category, so the admin route that linked stores to a category is closed.
 */
medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Admin - Product category store link", () => {
      let appContainer: MedusaContainer

      beforeEach(async () => {
        appContainer = getContainer()
        await createAdminUser(dbConnection, adminHeaders, appContainer)
      })

      it("has no route that links stores to a category", async () => {
        const seller = await createSellerUser(appContainer, {
          email: "category-link-seller@test.com",
          name: "Category Link Seller",
          autoApprove: true,
        })
        const [category] = await appContainer
          .resolve<IProductModuleService>(Modules.PRODUCT)
          .createProductCategories([
            { name: "Link Category", handle: "link-category", is_active: true },
          ])

        const status = await api
          .post(
            `/admin/product-categories/${category.id}/sellers`,
            { add: [seller.seller.id] },
            adminHeaders
          )
          .then((response: { status: number }) => response.status)
          .catch((error: { response: { status: number } }) => error.response.status)

        expect(status).toEqual(404)
      })
    })
  },
})
