import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import {
  adminHeaders,
  createAdminUser,
} from "../../../helpers/create-admin-user"
import { createSellerUser } from "../../../helpers/create-seller-user"
import { createVendorProduct } from "../../../helpers/create-product"
import { setStoreCurrencies } from "../../../helpers/store-currencies"

jest.setTimeout(120000)

type PriceInput = {
  variant_id: string
  currency_code: string
  amount: number
  min_quantity?: number | null
  max_quantity?: number | null
  rules?: Record<string, string>
}

type ListPrice = {
  id: string
  amount: number
  currency_code: string
  min_quantity: number | null
  max_quantity: number | null
}

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Admin - price list price validation", () => {
      let container: MedusaContainer
      let variantId: string

      const post = (url: string, body: object) =>
        api.post(url, body, adminHeaders).catch((e) => e.response)

      const createList = async (prices: PriceInput[] = []): Promise<string> => {
        const { data } = await api.post(
          `/admin/price-lists`,
          { title: "Admin liste", description: "Admin liste", prices },
          adminHeaders
        )
        return data.price_list.id
      }

      const listPrices = async (listId: string): Promise<ListPrice[]> => {
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data } = await query.graph({
          entity: "price",
          fields: ["id", "amount", "currency_code", "min_quantity", "max_quantity"],
          filters: { price_list_id: listId },
        })
        return data
          .map((price) => ({
            id: price.id,
            amount: Number(price.amount),
            currency_code: price.currency_code,
            min_quantity: price.min_quantity === null ? null : Number(price.min_quantity),
            max_quantity: price.max_quantity === null ? null : Number(price.max_quantity),
          }))
          .sort((a, b) => a.currency_code.localeCompare(b.currency_code))
      }

      const badPrices = (): PriceInput[] => [
        { variant_id: variantId, currency_code: "usd", amount: -5 },
        { variant_id: variantId, currency_code: "usd", amount: 0 },
        { variant_id: variantId, currency_code: "usd", amount: 1.234 },
        { variant_id: variantId, currency_code: "xyz", amount: 10 },
        { variant_id: variantId, currency_code: "try", amount: 10 },
        { variant_id: variantId, currency_code: "usd", amount: 10, min_quantity: -1 },
        { variant_id: variantId, currency_code: "usd", amount: 10, min_quantity: 1.5 },
        { variant_id: variantId, currency_code: "usd", amount: 10, max_quantity: 0 },
        { variant_id: variantId, currency_code: "usd", amount: 10, min_quantity: 5, max_quantity: 2 },
      ]

      beforeAll(() => {
        container = getContainer()
      })

      beforeEach(async () => {
        await setStoreCurrencies(container, ["usd", "eur"])
        await createAdminUser(dbConnection, adminHeaders, container)
        const owner = await createSellerUser(container, {
          email: "admin-pl-owner@test.com",
          name: "Admin PL Owner",
          autoApprove: true,
        })
        variantId = (
          await createVendorProduct(api, owner.headers, { title: "A", sku: "ADM-PL-A" })
        ).variants[0].id
      })

      it("rejects a non-positive, over-precise or foreign-currency price on create", async () => {
        const prices = badPrices()
        const responses = await Promise.all(
          prices.map((price) =>
            post(`/admin/price-lists`, {
              title: "Bozuk",
              description: "Bozuk",
              prices: [price],
            })
          )
        )
        expect(responses.map((response) => response.status)).toEqual(prices.map(() => 400))
        expect(responses.map((response) => response.data.type)).toEqual(
          prices.map(() => "invalid_data")
        )

        const lists = await api.get(`/admin/price-lists?q=Bozuk`, adminHeaders)
        expect(lists.data.price_lists).toEqual([])
      })

      it("rejects the same prices in a batch create or update", async () => {
        const listId = await createList([
          { variant_id: variantId, currency_code: "usd", amount: 50 },
        ])
        const [existing] = await listPrices(listId)

        const prices = badPrices()
        const [creates, updates] = await Promise.all([
          Promise.all(
            prices.map((price) =>
              post(`/admin/price-lists/${listId}/prices/batch`, { create: [price] })
            )
          ),
          Promise.all(
            prices.map((price) =>
              post(`/admin/price-lists/${listId}/prices/batch`, {
                update: [{ ...price, id: existing.id }],
              })
            )
          ),
        ])
        expect(creates.map((response) => response.status)).toEqual(prices.map(() => 400))
        expect(updates.map((response) => response.status)).toEqual(prices.map(() => 400))

        expect(await listPrices(listId)).toEqual([existing])
      })

      it("gives the vendor route's messages", async () => {
        const [amount, currency, quantity, range] = await Promise.all([
          post(`/admin/price-lists`, {
            title: "Bozuk",
            description: "Bozuk",
            prices: [{ variant_id: variantId, currency_code: "usd", amount: -5 }],
          }),
          post(`/admin/price-lists`, {
            title: "Bozuk",
            description: "Bozuk",
            prices: [{ variant_id: variantId, currency_code: "try", amount: 10 }],
          }),
          post(`/admin/price-lists`, {
            title: "Bozuk",
            description: "Bozuk",
            prices: [{ variant_id: variantId, currency_code: "usd", amount: 10, min_quantity: 1.5 }],
          }),
          post(`/admin/price-lists`, {
            title: "Bozuk",
            description: "Bozuk",
            prices: [
              { variant_id: variantId, currency_code: "usd", amount: 10, min_quantity: 5, max_quantity: 2 },
            ],
          }),
        ])
        expect(amount.data.message).toEqual(
          "Invalid request: Amount must be greater than 0 with at most 2 decimals"
        )
        expect(currency.data.message).toEqual("Currency try is not supported by the store")
        expect(currency.data.code).toEqual("price_currency_not_supported")
        expect(quantity.data.message).toEqual(
          "Invalid request: Quantity must be a whole number of at least 1"
        )
        expect(range.data.message).toEqual(
          "Invalid request: min_quantity cannot be greater than max_quantity"
        )
      })

      it("gives the price rule messages in the panel language", async () => {
        const turkish = { headers: { ...adminHeaders.headers, "accept-language": "tr" } }
        const postTr = (body: object) =>
          api.post(`/admin/price-lists`, body, turkish).catch((e) => e.response)
        const [amount, currency] = await Promise.all([
          postTr({
            title: "Bozuk",
            description: "Bozuk",
            prices: [
              { variant_id: variantId, currency_code: "usd", amount: -5, min_quantity: 5, max_quantity: 2 },
            ],
          }),
          postTr({
            title: "Bozuk",
            description: "Bozuk",
            prices: [{ variant_id: variantId, currency_code: "try", amount: 10 }],
          }),
        ])
        expect(amount.status).toEqual(400)
        expect(amount.data.message).toEqual(
          "Tutar 0'dan büyük olmalı ve en fazla 2 ondalık basamak içermelidir. En az adet, en çok adetten büyük olamaz."
        )
        expect(currency.status).toEqual(400)
        expect(currency.data.message).toEqual("TRY para birimi mağazada desteklenmiyor.")
      })

      it("does not take prices on a price list update", async () => {
        const listId = await createList([
          { variant_id: variantId, currency_code: "usd", amount: 50 },
        ])
        const before = await listPrices(listId)

        const response = await post(`/admin/price-lists/${listId}`, {
          title: "Yeni ad",
          prices: [{ variant_id: variantId, currency_code: "usd", amount: -5 }],
        })
        expect(response.status).toEqual(400)
        expect(await listPrices(listId)).toEqual(before)
      })

      it("still accepts valid prices on create, update and batch", async () => {
        const listId = await createList([
          {
            variant_id: variantId,
            currency_code: "USD",
            amount: 149.9,
            min_quantity: 2,
            max_quantity: 10,
          },
        ])
        const [created] = await listPrices(listId)
        expect(created).toEqual(
          expect.objectContaining({
            amount: 149.9,
            currency_code: "usd",
            min_quantity: 2,
            max_quantity: 10,
          })
        )

        const updated = await post(`/admin/price-lists/${listId}`, { title: "Yeni ad" })
        expect(updated.status).toEqual(200)

        const batch = await post(`/admin/price-lists/${listId}/prices/batch`, {
          create: [{ variant_id: variantId, currency_code: "eur", amount: 0.5 }],
          update: [{ id: created.id, variant_id: variantId, amount: 120.25, min_quantity: null }],
        })
        expect(batch.status).toEqual(200)

        expect(await listPrices(listId)).toEqual([
          expect.objectContaining({ amount: 0.5, currency_code: "eur" }),
          expect.objectContaining({ id: created.id, amount: 120.25, min_quantity: null }),
        ])

        const deleted = await post(`/admin/price-lists/${listId}/prices/batch`, {
          delete: [created.id],
        })
        expect(deleted.status).toEqual(200)
        expect(await listPrices(listId)).toEqual([
          expect.objectContaining({ amount: 0.5, currency_code: "eur" }),
        ])
      })
    })
  },
})
