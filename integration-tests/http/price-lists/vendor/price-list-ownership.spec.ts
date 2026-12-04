import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { createSellerUser } from "../../../helpers/create-seller-user"
import { createVendorProduct } from "../../../helpers/create-product"
import { setStoreCurrencies } from "../../../helpers/store-currencies"

jest.setTimeout(60000)

type Headers = { headers: Record<string, string> }

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api }) => {
    describe("Vendor - price list ownership", () => {
      let container: MedusaContainer
      let seller1Headers: Headers
      let seller2Headers: Headers

      const variantPrices = async (variantId: string) => {
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data: variants } = await query.graph({
          entity: "product_variant",
          fields: ["price_set.id"],
          filters: { id: variantId },
        })
        const { data } = await query.graph({
          entity: "price",
          fields: ["id", "price_list_id"],
          filters: { price_set_id: variants[0].price_set.id },
        })
        return data as { id: string; price_list_id: string | null }[]
      }

      const regularPriceId = async (variantId: string): Promise<string> => {
        const prices = await variantPrices(variantId)
        const regular = prices.find((p) => !p.price_list_id)
        if (!regular) {
          throw new Error(`no regular price: ${JSON.stringify(prices)}`)
        }
        return regular.id
      }

      const readPrice = async (id: string) => {
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data } = await query.graph({
          entity: "price",
          fields: ["id", "amount", "price_list_id"],
          filters: { id },
        })
        return data[0]
      }

      const priceListPricesOf = async (variantId: string) =>
        (await variantPrices(variantId)).filter((p) => !!p.price_list_id)

      const createList = async (headers: Headers, prices: object[] = []) => {
        const { data } = await api.post(
          `/vendor/price-lists`,
          { title: "Liste", description: "Liste", prices },
          headers
        )
        return data.price_list
      }

      beforeAll(() => {
        container = getContainer()
      })

      beforeEach(async () => {
        await setStoreCurrencies(container, ["usd"])
        seller1Headers = (
          await createSellerUser(container, { email: "pl1@test.com", name: "PL One" })
        ).headers
        seller2Headers = (
          await createSellerUser(container, { email: "pl2@test.com", name: "PL Two" })
        ).headers
      })

      it("rejects another store's variant when creating a price list", async () => {
        const product = await createVendorProduct(api, seller1Headers, { title: "S1 urun" })
        const variantId = product.variants[0].id

        const response = await api
          .post(
            `/vendor/price-lists`,
            {
              title: "Rakip",
              description: "Rakip",
              prices: [{ variant_id: variantId, currency_code: "usd", amount: 1 }],
            },
            seller2Headers
          )
          .catch((e) => e.response)

        expect(response.status).toEqual(404)
        expect(await priceListPricesOf(variantId)).toEqual([])
        const lists = await api.get(`/vendor/price-lists`, seller2Headers)
        expect(lists.data.price_lists).toEqual([])
      })

      it("rejects another store's variant in a batch create or update", async () => {
        const product = await createVendorProduct(api, seller1Headers, { title: "S1 urun" })
        const variantId = product.variants[0].id
        const own = await createVendorProduct(api, seller2Headers, { title: "S2 urun" })
        const ownVariantId = own.variants[0].id
        const list = await createList(seller2Headers, [
          { variant_id: ownVariantId, currency_code: "usd", amount: 50 },
        ])
        const [ownPrice] = await priceListPricesOf(ownVariantId)

        const create = await api
          .post(
            `/vendor/price-lists/${list.id}/prices/batch`,
            { create: [{ variant_id: variantId, currency_code: "usd", amount: 1 }] },
            seller2Headers
          )
          .catch((e) => e.response)
        expect(create.status).toEqual(404)
        expect(await priceListPricesOf(variantId)).toEqual([])

        const update = await api
          .post(
            `/vendor/price-lists/${list.id}/prices/batch`,
            {
              update: [
                { id: ownPrice.id, variant_id: variantId, currency_code: "usd", amount: 2 },
              ],
            },
            seller2Headers
          )
          .catch((e) => e.response)
        expect(update.status).toEqual(404)
        expect((await readPrice(ownPrice.id)).amount).toEqual(50)
        expect(await priceListPricesOf(variantId)).toEqual([])
      })

      it("cannot delete or change a regular price or another list's price", async () => {
        const product = await createVendorProduct(api, seller1Headers, {
          title: "S1 urun",
          variants: [{ title: "Default", prices: [{ amount: 900, currency_code: "usd" }] }],
        })
        const variantId = product.variants[0].id
        const regularId = await regularPriceId(variantId)
        const regularBefore = await readPrice(regularId)
        const seller1List = await createList(seller1Headers, [
          { variant_id: variantId, currency_code: "usd", amount: 700 },
        ])
        const [foreignListPrice] = await priceListPricesOf(variantId)
        const own = await createVendorProduct(api, seller2Headers, { title: "S2 urun" })
        const list = await createList(seller2Headers, [
          { variant_id: own.variants[0].id, currency_code: "usd", amount: 50 },
        ])
        const [ownPrice] = await priceListPricesOf(own.variants[0].id)

        const attempts = [regularId, foreignListPrice.id].flatMap((id) => [
          api
            .post(`/vendor/price-lists/${list.id}/prices/batch`, { delete: [id] }, seller2Headers)
            .catch((e) => e.response),
          api
            .post(
              `/vendor/price-lists/${list.id}/prices/batch`,
              {
                update: [
                  { id, variant_id: own.variants[0].id, currency_code: "usd", amount: 1 },
                ],
              },
              seller2Headers
            )
            .catch((e) => e.response),
        ])
        expect((await Promise.all(attempts)).map((r) => r.status)).toEqual([404, 404, 404, 404])

        // A request mixing an own id with a foreign one changes nothing.
        const mixed = await api
          .post(
            `/vendor/price-lists/${list.id}/prices/batch`,
            { delete: [ownPrice.id, regularId] },
            seller2Headers
          )
          .catch((e) => e.response)
        expect(mixed.status).toEqual(404)
        expect(await readPrice(ownPrice.id)).toBeDefined()

        expect(await readPrice(regularId)).toEqual(regularBefore)
        expect(await readPrice(foreignListPrice.id)).toEqual(
          expect.objectContaining({ amount: 700, price_list_id: seller1List.id })
        )
      })

      it("still edits its own list's prices", async () => {
        const own = await createVendorProduct(api, seller2Headers, { title: "S2 urun" })
        const variantId = own.variants[0].id
        const list = await createList(seller2Headers)

        const created = await api.post(
          `/vendor/price-lists/${list.id}/prices/batch`,
          { create: [{ variant_id: variantId, currency_code: "usd", amount: 40 }] },
          seller2Headers
        )
        expect(created.status).toEqual(200)
        const priceId = created.data.created[0].id

        const updated = await api.post(
          `/vendor/price-lists/${list.id}/prices/batch`,
          { update: [{ id: priceId, variant_id: variantId, currency_code: "usd", amount: 30 }] },
          seller2Headers
        )
        expect(updated.status).toEqual(200)
        expect((await readPrice(priceId)).amount).toEqual(30)

        const deleted = await api.post(
          `/vendor/price-lists/${list.id}/prices/batch`,
          { delete: [priceId] },
          seller2Headers
        )
        expect(deleted.status).toEqual(200)
        expect(await readPrice(priceId)).toBeUndefined()
      })
    })
  },
})
