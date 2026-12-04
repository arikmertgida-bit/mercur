import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ISalesChannelModuleService, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { syncTestCustomFields } from "../../../helpers/custom-fields"
import {
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../helpers/create-admin-user"
import { seedSellerProductWithShipping } from "../../../helpers/split-order-checkout"
import { setStoreCurrencies } from "../../../helpers/store-currencies"

jest.setTimeout(180000)

type Headers = { headers: Record<string, string> }
type Seed = Awaited<ReturnType<typeof seedSellerProductWithShipping>>

const percentOff = {
  type: "standard",
  application_method: { type: "percentage", target_type: "order", value: 10 },
}

/**
 * The Own store names another store's record in a request body. Every such
 * request answers 404 and the other store's record stays as it was.
 */
medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api }) => {
    describe("Vendor - another store's ids in request bodies", () => {
      let container: MedusaContainer
      let salesChannelId: string
      let own: Seed
      let foreign: Seed

      const expect404 = async (path: string, body: object, headers: Headers) => {
        const response = await api.post(path, body, headers).catch((e) => e.response)
        expect({ path, status: response.status }).toEqual({ path, status: 404 })
      }

      beforeAll(async () => {
        container = getContainer()
        await syncTestCustomFields(container)
      })

      beforeEach(async () => {
        salesChannelId = (
          await container
            .resolve<ISalesChannelModuleService>(Modules.SALES_CHANNEL)
            .createSalesChannels({ name: "Body Ids Channel" })
        ).id
        const seed = { container, api, salesChannelId, stocked: 10, price: 100 }
        own = await seedSellerProductWithShipping({ ...seed, email: "own@test.com", name: "Own" })
        foreign = await seedSellerProductWithShipping({
          ...seed,
          email: "foreign@test.com",
          name: "Foreign",
        })
      })

      it("cannot change a rule of another store's promotion", async () => {
        const withRule = {
          ...percentOff,
          rules: [{ attribute: "currency_code", operator: "eq", values: ["usd"] }],
        }
        const ownPromotion = (await api.post(`/vendor/promotions`, withRule, own.headers)).data
          .promotion
        const foreignPromotion = (
          await api.post(`/vendor/promotions`, withRule, foreign.headers)
        ).data.promotion
        const foreignRuleId = foreignPromotion.rules[0].id

        await expect404(
          `/vendor/promotions/${ownPromotion.id}/rules/batch`,
          { update: [{ id: foreignRuleId, values: ["eur"] }] },
          own.headers
        )
        await expect404(
          `/vendor/promotions/${ownPromotion.id}/rules/batch`,
          { delete: [foreignRuleId] },
          own.headers
        )

        const reread = (
          await api.get(`/vendor/promotions/${foreignPromotion.id}?fields=*rules,*rules.values`, foreign.headers)
        ).data.promotion
        expect(reread.rules.map((rule: { id: string }) => rule.id)).toEqual([foreignRuleId])
        expect(reread.rules[0].values.map((value: { value: string }) => value.value)).toEqual(["usd"])

        const ownRuleId = ownPromotion.rules[0].id
        const allowed = await api.post(
          `/vendor/promotions/${ownPromotion.id}/rules/batch`,
          { update: [{ id: ownRuleId, values: ["eur"] }] },
          own.headers
        )
        expect(allowed.status).toEqual(200)
      })

      it("cannot attach a promotion to another store's campaign", async () => {
        const campaign = (
          await api.post(
            `/vendor/campaigns`,
            { name: "Foreign Campaign", campaign_identifier: "foreign-campaign-1" },
            foreign.headers
          )
        ).data.campaign

        const ownCampaign = (
          await api.post(
            `/vendor/campaigns`,
            { name: "Own Campaign", campaign_identifier: "own-campaign-1" },
            own.headers
          )
        ).data.campaign
        const accepted = await api
          .post(`/vendor/promotions`, { ...percentOff, campaign_id: ownCampaign.id }, own.headers)
          .catch((e) => e.response)
        expect({ status: accepted.status, body: accepted.data }).toEqual(
          expect.objectContaining({ status: 200 })
        )

        const promotionId = (await api.post(`/vendor/promotions`, percentOff, own.headers)).data
          .promotion.id
        await expect404(`/vendor/promotions/${promotionId}`, { campaign_id: campaign.id }, own.headers)
        const kept = (
          await api.get(`/vendor/promotions/${promotionId}?fields=id,campaign_id`, own.headers)
        ).data.promotion
        expect(kept.campaign_id ?? null).toBeNull()

        await expect404(`/vendor/promotions`, { ...percentOff, campaign_id: campaign.id }, own.headers)

        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data: links } = await query.graph({
          entity: "campaign_seller",
          fields: ["seller_id"],
          filters: { campaign_id: campaign.id },
        })
        expect(links.map((link: { seller_id: string }) => link.seller_id)).toEqual([
          foreign.sellerId,
        ])
        const read = await api
          .get(`/vendor/campaigns/${campaign.id}`, own.headers)
          .catch((e) => e.response)
        expect(read.status).toEqual(404)
      })

      it("cannot import prices for another store's variant or into its price list", async () => {
        await setStoreCurrencies(container, ["usd"])
        const listOf = async (headers: Headers) =>
          (
            await api.post(
              `/vendor/price-lists`,
              { title: "Liste", description: "Liste" },
              headers
            )
          ).data.price_list.id
        const ownList = await listOf(own.headers)
        const foreignList = await listOf(foreign.headers)
        const rows = [{ row: 2, variant_id: foreign.variantId, currency_code: "usd", amount: 1 }]

        const preview = await api.post(
          `/vendor/price-lists/${ownList}/prices/import`,
          { rows, dry_run: true },
          own.headers
        )
        expect(preview.data.rows).toEqual([
          { row: 2, status: "error", code: "variant_not_found" },
        ])
        const save = await api
          .post(`/vendor/price-lists/${ownList}/prices/import`, { rows, dry_run: false }, own.headers)
          .catch((e) => e.response)
        expect(save.status).toEqual(400)

        await expect404(
          `/vendor/price-lists/${foreignList}/prices/import`,
          { rows: [{ ...rows[0], variant_id: own.variantId }], dry_run: false },
          own.headers
        )

        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data } = await query.graph({
          entity: "price",
          fields: ["id"],
          filters: { price_list_id: [ownList, foreignList] },
        })
        expect(data).toEqual([])
      })

      it("cannot take another store's product out of a sales channel", async () => {
        await expect404(
          `/vendor/sales-channels/${salesChannelId}/products`,
          { remove: [foreign.product.id] },
          own.headers
        )

        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data } = await query.graph({
          entity: "product",
          fields: ["sales_channels.id"],
          filters: { id: foreign.product.id },
        })
        expect(data[0].sales_channels.map((channel: { id: string }) => channel.id)).toContain(
          salesChannelId
        )
      })

      it("cannot stock a new inventory item at another store's location", async () => {
        await expect404(
          `/vendor/inventory-items`,
          { sku: "OWN-AT-FOREIGN", location_levels: [{ location_id: foreign.stockLocationId }] },
          own.headers
        )

        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data } = await query.graph({
          entity: "inventory_item",
          fields: ["id"],
          filters: { sku: "OWN-AT-FOREIGN" },
        })
        expect(data).toEqual([])
      })

      it("cannot open a stock location on another store's address", async () => {
        const address = { address_1: "Depo Sokak 1", city: "Ankara", country_code: "tr" }
        const createLocation = async (name: string, headers: Headers) => {
          const id = (await api.post(`/vendor/stock-locations`, { name, address }, headers)).data
            .stock_location.id
          const read = (
            await api.get(`/vendor/stock-locations/${id}?fields=id,address_id`, headers)
          ).data.stock_location
          return { id, addressId: read.address_id as string }
        }
        const foreignLocation = await createLocation("Foreign Address", foreign.headers)
        expect(foreignLocation.addressId).toEqual(expect.any(String))

        await expect404(
          `/vendor/stock-locations`,
          { name: "Borrowed Address", address_id: foreignLocation.addressId },
          own.headers
        )
        const ownLocation = await createLocation("Own Address", own.headers)
        await expect404(
          `/vendor/stock-locations/${ownLocation.id}`,
          { address_id: foreignLocation.addressId },
          own.headers
        )

        const kept = await api.post(
          `/vendor/stock-locations/${ownLocation.id}`,
          { address_id: ownLocation.addressId },
          own.headers
        )
        expect(kept.status).toEqual(200)
        const locations = (await api.get(`/vendor/stock-locations?fields=id,address_id`, own.headers))
          .data.stock_locations
        expect(
          locations.filter(
            (row: { address_id: string | null }) => row.address_id === foreignLocation.addressId
          )
        ).toEqual([])
      })

      it("hides a requested return reason until the admin accepts it", async () => {
        const requested = (
          await api.post(
            `/vendor/requests/return-reasons`,
            { value: "requested_reason", label: "Requested Reason" },
            foreign.headers
          )
        ).data.request
        expect(requested.id).toEqual(expect.any(String))

        const vendorRead = await api
          .get(`/vendor/return-reasons/${requested.id}`, own.headers)
          .catch((e) => e.response)
        expect(vendorRead.status).toEqual(404)

        const storeHeaders = generateStoreHeaders({
          publishableKey: await generatePublishableKey(container),
        })
        const storeRead = await api
          .get(`/store/return-reasons/${requested.id}`, storeHeaders)
          .catch((e) => e.response)
        expect(storeRead.status).toEqual(404)

        const visible = (
          await container
            .resolve(Modules.ORDER)
            .createReturnReasons([{ value: "admin_reason", label: "Admin Reason" }])
        )[0]
        expect((await api.get(`/vendor/return-reasons/${visible.id}`, own.headers)).status).toEqual(200)
        expect((await api.get(`/store/return-reasons/${visible.id}`, storeHeaders)).status).toEqual(200)
      })
    })
  },
})
