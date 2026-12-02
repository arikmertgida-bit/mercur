import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  IRegionModuleService,
  ISalesChannelModuleService,
  MedusaContainer,
} from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { createCustomerUser } from "../../../helpers/create-customer-user"
import { syncTestCustomFields } from "../../../helpers/custom-fields"
import {
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../helpers/create-admin-user"
import {
  completeSplitOrderCheckout,
  seedSellerProductWithShipping,
} from "../../../helpers/split-order-checkout"

jest.setTimeout(180000)

type Headers = { headers: Record<string, string> }
type Seed = Awaited<ReturnType<typeof seedSellerProductWithShipping>>

/**
 * A seller works on its own order but names another store's shipping option
 * or stock location in the body. Every such request answers 404 and changes
 * nothing.
 */
medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api }) => {
    describe("Vendor - ids in order request bodies", () => {
      let container: MedusaContainer
      let own: Seed
      let foreign: Seed
      let order: { id: string; items: { id: string }[] }
      let placeOrder: (variantId: string) => Promise<{ id: string }>

      const expect404 = async (path: string, body: object, headers: Headers) => {
        const response = await api.post(path, body, headers).catch((e) => e.response)
        expect({ path, status: response.status }).toEqual({ path, status: 404 })
      }

      const orderShippingOptionIds = async (orderId: string): Promise<string[]> => {
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data } = await query.graph({
          entity: "order",
          fields: ["shipping_methods.shipping_option_id"],
          filters: { id: orderId },
        })
        return (data[0].shipping_methods ?? []).map(
          (method: { shipping_option_id: string }) => method.shipping_option_id
        )
      }

      beforeAll(async () => {
        container = getContainer()
        await syncTestCustomFields(container)
      })

      beforeEach(async () => {
        const customer = await createCustomerUser(container, {
          email: "bodyowner@test.com",
          first_name: "Body",
          last_name: "Owner",
        })
        const apiKey = await generatePublishableKey(container)
        const storeHeaders = {
          headers: {
            ...generateStoreHeaders({ publishableKey: apiKey }).headers,
            ...customer.headers.headers,
          },
        }
        const salesChannel = await container
          .resolve<ISalesChannelModuleService>(Modules.SALES_CHANNEL)
          .createSalesChannels({ name: "Body Ownership Channel" })
        const region = await container
          .resolve<IRegionModuleService>(Modules.REGION)
          .createRegions({ name: "Body Region", currency_code: "usd", countries: ["us"] })
        await container.resolve(ContainerRegistrationKeys.LINK).create({
          [Modules.REGION]: { region_id: region.id },
          [Modules.PAYMENT]: { payment_provider_id: "pp_system_default" },
        })

        const seed = { container, api, salesChannelId: salesChannel.id, stocked: 10, price: 100 }
        own = await seedSellerProductWithShipping({ ...seed, email: "own@test.com", name: "Own" })
        foreign = await seedSellerProductWithShipping({
          ...seed,
          email: "foreign@test.com",
          name: "Foreign",
        })

        placeOrder = (variantId: string) =>
          completeSplitOrderCheckout({
            container,
            api,
            storeHeaders,
            regionId: region.id,
            salesChannelId: salesChannel.id,
            email: customer.customer.email!,
            variantId,
          })
        const placed = await placeOrder(own.variantId)
        order = (
          await api.get(`/vendor/orders/${placed.id}?fields=id,*items`, own.headers)
        ).data.order
      })

      it("rejects another store's shipping option on returns, claims, exchanges and order edits", async () => {
        const option = { shipping_option_id: foreign.shippingOptionId }
        const before = await orderShippingOptionIds(order.id)

        const returnId = (
          await api.post(`/vendor/returns`, { order_id: order.id }, own.headers)
        ).data.return.id
        await expect404(`/vendor/returns/${returnId}/shipping-method`, option, own.headers)
        await api.delete(`/vendor/returns/${returnId}/request`, own.headers)

        const claimId = (
          await api.post(`/vendor/claims`, { type: "refund", order_id: order.id }, own.headers)
        ).data.claim.id
        await expect404(`/vendor/claims/${claimId}/inbound/shipping-method`, option, own.headers)
        await expect404(`/vendor/claims/${claimId}/outbound/shipping-method`, option, own.headers)
        await api.delete(`/vendor/claims/${claimId}/request`, own.headers)

        const exchangeId = (
          await api.post(`/vendor/exchanges`, { order_id: order.id }, own.headers)
        ).data.exchange.id
        await expect404(`/vendor/exchanges/${exchangeId}/inbound/shipping-method`, option, own.headers)
        await expect404(`/vendor/exchanges/${exchangeId}/outbound/shipping-method`, option, own.headers)
        await api.delete(`/vendor/exchanges/${exchangeId}/request`, own.headers)

        await api.post(`/vendor/order-edits`, { order_id: order.id }, own.headers)
        await expect404(`/vendor/order-edits/${order.id}/shipping-method`, option, own.headers)

        expect(await orderShippingOptionIds(order.id)).toEqual(before)
      })

      it("still accepts its own shipping option", async () => {
        await api.post(`/vendor/order-edits`, { order_id: order.id }, own.headers)
        const response = await api.post(
          `/vendor/order-edits/${order.id}/shipping-method`,
          { shipping_option_id: own.shippingOptionId },
          own.headers
        )
        expect(response.status).toEqual(200)
      })

      it("rejects another store's stock location on fulfillments, returns and reservations", async () => {
        const location = { location_id: foreign.stockLocationId }

        await expect404(
          `/vendor/orders/${order.id}/fulfillments`,
          { items: [{ id: order.items[0].id, quantity: 1 }], requires_shipping: true, ...location },
          own.headers
        )
        const afterFulfillment = (
          await api.get(`/vendor/orders/${order.id}?fields=fulfillment_status`, own.headers)
        ).data.order
        expect(afterFulfillment.fulfillment_status).toEqual("not_fulfilled")

        await expect404(`/vendor/returns`, { order_id: order.id, ...location }, own.headers)

        const returnId = (
          await api.post(`/vendor/returns`, { order_id: order.id }, own.headers)
        ).data.return.id
        await expect404(`/vendor/returns/${returnId}`, location, own.headers)
        await api.delete(`/vendor/returns/${returnId}/request`, own.headers)

        const claimId = (
          await api.post(`/vendor/claims`, { type: "refund", order_id: order.id }, own.headers)
        ).data.claim.id
        await expect404(
          `/vendor/claims/${claimId}/inbound/items`,
          { items: [{ id: order.items[0].id, quantity: 1 }], ...location },
          own.headers
        )
        await api.delete(`/vendor/claims/${claimId}/request`, own.headers)

        const exchangeId = (
          await api.post(`/vendor/exchanges`, { order_id: order.id }, own.headers)
        ).data.exchange.id
        await expect404(
          `/vendor/exchanges/${exchangeId}/inbound/items`,
          { items: [{ id: order.items[0].id, quantity: 1 }], ...location },
          own.headers
        )
        await api.delete(`/vendor/exchanges/${exchangeId}/request`, own.headers)

        const reservation = (await api.get(`/vendor/reservations`, own.headers)).data
          .reservations[0]
        await expect404(`/vendor/reservations/${reservation.id}`, location, own.headers)
        const reread = (await api.get(`/vendor/reservations/${reservation.id}`, own.headers)).data
          .reservation
        expect(reread.location_id).toEqual(own.stockLocationId)
      })

      it("rejects another store's stock location when creating a reservation", async () => {
        const listed = (await api.get(`/vendor/reservations`, own.headers)).data
        const reservation = listed.reservations[0]

        await expect404(
          `/vendor/reservations`,
          {
            inventory_item_id: reservation.inventory_item_id,
            location_id: foreign.stockLocationId,
            quantity: 1,
          },
          own.headers
        )

        expect((await api.get(`/vendor/reservations`, own.headers)).data.count).toEqual(listed.count)
      })

      it("rejects a line item of another store's order", async () => {
        const foreignPlaced = await placeOrder(foreign.variantId)
        const foreignOrder = (
          await api.get(`/vendor/orders/${foreignPlaced.id}?fields=id,*items`, foreign.headers)
        ).data.order
        const foreignItem = { id: foreignOrder.items[0].id, quantity: 1 }

        const claimId = (
          await api.post(`/vendor/claims`, { type: "refund", order_id: order.id }, own.headers)
        ).data.claim.id
        await expect404(`/vendor/claims/${claimId}/claim-items`, { items: [foreignItem] }, own.headers)
        await api.delete(`/vendor/claims/${claimId}/request`, own.headers)

        await expect404(
          `/vendor/orders/${order.id}/fulfillments`,
          { items: [foreignItem], requires_shipping: true, location_id: own.stockLocationId },
          own.headers
        )
      })

      it("does not tie a reservation to another store's line item", async () => {
        const foreignPlaced = await placeOrder(foreign.variantId)
        const foreignOrder = (
          await api.get(`/vendor/orders/${foreignPlaced.id}?fields=id,*items`, foreign.headers)
        ).data.order

        const ownReservation = (await api.get(`/vendor/reservations`, own.headers)).data
          .reservations[0]
        await expect404(
          `/vendor/reservations`,
          {
            inventory_item_id: ownReservation.inventory_item_id,
            location_id: own.stockLocationId,
            line_item_id: foreignOrder.items[0].id,
            quantity: 1,
          },
          own.headers
        )
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data: linked } = await query.graph({
          entity: "reservation",
          fields: ["id"],
          filters: { line_item_id: foreignOrder.items[0].id },
        })
        expect(linked).toHaveLength(1)
      })
    })
  },
})
