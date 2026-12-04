import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ICustomerModuleService, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

import { createSellerUser } from "../../../helpers/create-seller-user"
import { createCustomerUser } from "../../../helpers/create-customer-user"
import { generatePublishableKey, generateStoreHeaders } from "../../../helpers/create-admin-user"

jest.setTimeout(120000)

type RequestHeaders = { headers: Record<string, string> }

// A customer can position (centre) their profile photo inside its circular
// frame on the storefront; the position lives next to avatar_url in the
// customer's metadata. Every surface that shows that photo must show it the
// same way, so every route that hands out avatar_url also hands out the
// validated avatar_position (or null when none / malformed).
medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api }) => {
    describe("Vendor - customer avatar position", () => {
      let appContainer: MedusaContainer
      let sellerHeaders: RequestHeaders
      let sellerHandle: string

      beforeAll(async () => {
        appContainer = getContainer()
      })

      beforeEach(async () => {
        const sellerResult = await createSellerUser(appContainer, {
          email: "avatar-seller@test.com",
          name: "Avatar Seller",
        })
        sellerHeaders = sellerResult.headers
        sellerHandle = sellerResult.seller.handle
      })

      const createCustomerWithMetadata = async (
        email: string,
        metadata: Record<string, string | number | boolean | Record<string, number | string>>
      ) => {
        const result = await createCustomerUser(appContainer, {
          email,
          first_name: "Avatar",
          last_name: "Owner",
        })
        const customerModule = appContainer.resolve<ICustomerModuleService>(Modules.CUSTOMER)
        await customerModule.updateCustomers(result.customer.id, { metadata })
        return result
      }

      it("returns the saved avatar position with the avatar url", async () => {
        const { customer } = await createCustomerWithMetadata("positioned@test.com", {
          avatar_url: "http://localhost:9002/kayi-media/customer-a--photo.jpg",
          avatar_position: { x: 20, y: 75 },
        })

        const response = await api.get(`/vendor/customers/${customer.id}/avatar`, sellerHeaders)

        expect(response.status).toBe(200)
        expect(response.data).toEqual({
          avatar_url: "http://localhost:9002/kayi-media/customer-a--photo.jpg",
          avatar_position: { x: 20, y: 75 },
        })
      })

      it("returns a null position when none is saved or it is out of range", async () => {
        const { customer: plain } = await createCustomerWithMetadata("plain@test.com", {
          avatar_url: "http://localhost:9002/kayi-media/customer-b--photo.jpg",
        })
        const { customer: broken } = await createCustomerWithMetadata("broken@test.com", {
          avatar_url: "http://localhost:9002/kayi-media/customer-c--photo.jpg",
          avatar_position: { x: 150, y: "top" },
        })

        const plainResponse = await api.get(`/vendor/customers/${plain.id}/avatar`, sellerHeaders)
        const brokenResponse = await api.get(`/vendor/customers/${broken.id}/avatar`, sellerHeaders)

        expect(plainResponse.data.avatar_position).toBeNull()
        expect(brokenResponse.data.avatar_position).toBeNull()
      })

      it("lists followers with their avatar position", async () => {
        const { headers: customerHeaders } = await createCustomerWithMetadata(
          "follower@test.com",
          {
            avatar_url: "http://localhost:9002/kayi-media/customer-d--photo.jpg",
            avatar_position: { x: 0, y: 100 },
          }
        )
        const publishableKey = await generatePublishableKey(appContainer)
        const storeHeaders = generateStoreHeaders({ publishableKey })

        await api.post(`/store/sellers/${sellerHandle}/follow`, {}, {
          headers: { ...storeHeaders.headers, ...customerHeaders.headers },
        })

        const response = await api.get("/vendor/followers", sellerHeaders)

        expect(response.status).toBe(200)
        expect(response.data.followers).toEqual([
          expect.objectContaining({
            avatar_url: "http://localhost:9002/kayi-media/customer-d--photo.jpg",
            avatar_position: { x: 0, y: 100 },
          }),
        ])
      })
    })
  },
})
