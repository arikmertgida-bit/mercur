import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { addSellerMemberWorkflow } from "@mercurjs/core/workflows"
import { SellerRole } from "@mercurjs/types"
import jwt from "jsonwebtoken"

import { createSellerUser } from "../../../helpers/create-seller-user"
import { createVendorProduct } from "../../../helpers/create-product"
import { setStoreCurrencies } from "../../../helpers/store-currencies"

jest.setTimeout(120000)

type Headers = { headers: Record<string, string> }

type ImportRow = {
  row: number
  variant_id?: string
  sku?: string
  currency_code: string
  amount: number | string
  min_quantity?: number | string | null
  max_quantity?: number | string | null
}

type RowResult = {
  row: number
  status: "create" | "update" | "unchanged" | "error"
  code?: string
  variant_id?: string
  sku?: string
  current_amount?: number
}

type ListPrice = {
  id: string
  amount: number
  currency_code: string
  min_quantity: number | null
  max_quantity: number | null
  variant_id: string
}

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api }) => {
    describe("Vendor - price list import", () => {
      let container: MedusaContainer
      let owner: Awaited<ReturnType<typeof createSellerUser>>
      let rival: Awaited<ReturnType<typeof createSellerUser>>
      let variantA: string
      let variantB: string
      let rivalVariant: string

      const post = (url: string, body: object, headers: Headers) =>
        api.post(url, body, headers).catch((e) => e.response)

      const createList = async (headers: Headers, prices: object[] = []) => {
        const { data } = await api.post(
          `/vendor/price-lists`,
          { title: "Toplu", description: "Toplu", prices },
          headers
        )
        return data.price_list.id as string
      }

      const importRows = (
        listId: string,
        rows: ImportRow[],
        dry_run: boolean,
        headers: Headers = owner.headers
      ) => post(`/vendor/price-lists/${listId}/prices/import`, { rows, dry_run }, headers)

      const listPrices = async (listId: string): Promise<ListPrice[]> => {
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data } = await query.graph({
          entity: "price",
          fields: [
            "id",
            "amount",
            "currency_code",
            "min_quantity",
            "max_quantity",
            "price_set.variant.id",
          ],
          filters: { price_list_id: listId },
        })
        return data
          .map((price) => ({
            id: price.id,
            amount: Number(price.amount),
            currency_code: price.currency_code,
            min_quantity: price.min_quantity === null ? null : Number(price.min_quantity),
            max_quantity: price.max_quantity === null ? null : Number(price.max_quantity),
            variant_id: price.price_set.variant.id,
          }))
          .sort((a, b) =>
            `${a.variant_id}${a.currency_code}${a.min_quantity}`.localeCompare(
              `${b.variant_id}${b.currency_code}${b.min_quantity}`
            )
          )
      }

      const memberHeaders = async (role: SellerRole): Promise<Headers> => {
        const member = await createSellerUser(container, {
          email: "pl-import-member@test.com",
          name: "Member Home",
          autoApprove: true,
        })
        await addSellerMemberWorkflow(container).run({
          input: { seller_id: owner.seller.id, member_id: member.member.id, role_id: role },
        })
        const { jwtSecret, jwtOptions } = container.resolve(
          ContainerRegistrationKeys.CONFIG_MODULE
        ).projectConfig.http
        const token = jwt.sign(
          {
            actor_id: member.member.id,
            actor_type: "member",
            auth_identity_id: member.authIdentity.id,
          },
          jwtSecret,
          { expiresIn: "1d", ...jwtOptions }
        )
        return { headers: { authorization: `Bearer ${token}`, "x-seller-id": owner.seller.id } }
      }

      beforeAll(() => {
        container = getContainer()
      })

      beforeEach(async () => {
        await setStoreCurrencies(container, ["usd", "eur"])
        owner = await createSellerUser(container, {
          email: "pl-import-owner@test.com",
          name: "Import Owner",
          autoApprove: true,
        })
        rival = await createSellerUser(container, {
          email: "pl-import-rival@test.com",
          name: "Import Rival",
          autoApprove: true,
        })
        variantA = (await createVendorProduct(api, owner.headers, { title: "A", sku: "PL-A" }))
          .variants[0].id
        variantB = (await createVendorProduct(api, owner.headers, { title: "B", sku: "PL-B" }))
          .variants[0].id
        rivalVariant = (
          await createVendorProduct(api, rival.headers, { title: "X", sku: "PL-X" })
        ).variants[0].id
      })

      describe("price validation on the existing routes", () => {
        const badPrices = (): object[] => [
          { variant_id: variantA, currency_code: "usd", amount: -5 },
          { variant_id: variantA, currency_code: "usd", amount: 0 },
          { variant_id: variantA, currency_code: "usd", amount: 1.234 },
          { variant_id: variantA, currency_code: "xyz", amount: 10 },
          { variant_id: variantA, currency_code: "try", amount: 10 },
          { variant_id: variantA, currency_code: "usd", amount: 10, min_quantity: -1 },
          { variant_id: variantA, currency_code: "usd", amount: 10, min_quantity: 1.5 },
          { variant_id: variantA, currency_code: "usd", amount: 10, max_quantity: 0 },
          { variant_id: variantA, currency_code: "usd", amount: 10, min_quantity: 5, max_quantity: 2 },
        ]

        it("rejects a non-positive, over-precise or foreign-currency price on create", async () => {
          const prices = badPrices()
          const responses = await Promise.all(
            prices.map((price) =>
              post(
                `/vendor/price-lists`,
                { title: "Bozuk", description: "Bozuk", prices: [price] },
                owner.headers
              )
            )
          )
          expect(responses.map((response) => response.status)).toEqual(prices.map(() => 400))
          const lists = await api.get(`/vendor/price-lists`, owner.headers)
          expect(lists.data.price_lists).toEqual([])
        })

        it("gives the price rule messages in the panel language", async () => {
          const turkish = { headers: { ...owner.headers.headers, "accept-language": "tr" } }
          const [amount, quantity, currency] = await Promise.all(
            [
              { variant_id: variantA, currency_code: "usd", amount: 0 },
              { variant_id: variantA, currency_code: "usd", amount: 10, max_quantity: 0 },
              { variant_id: variantA, currency_code: "xyz", amount: 10 },
            ].map((price) =>
              post(
                `/vendor/price-lists`,
                { title: "Bozuk", description: "Bozuk", prices: [price] },
                turkish
              )
            )
          )
          expect(amount.data.message).toEqual(
            "Tutar 0'dan büyük olmalı ve en fazla 2 ondalık basamak içermelidir."
          )
          expect(quantity.data.message).toEqual("Adet en az 1 olan bir tam sayı olmalıdır.")
          expect(currency.data.code).toEqual("price_currency_not_supported")
          expect(currency.data.message).toEqual("XYZ para birimi mağazada desteklenmiyor.")
        })

        it("rejects the same prices in a batch create or update", async () => {
          const listId = await createList(owner.headers, [
            { variant_id: variantA, currency_code: "usd", amount: 50 },
          ])
          const [existing] = await listPrices(listId)

          const prices = badPrices()
          const [creates, updates] = await Promise.all([
            Promise.all(
              prices.map((price) =>
                post(`/vendor/price-lists/${listId}/prices/batch`, { create: [price] }, owner.headers)
              )
            ),
            Promise.all(
              prices.map((price) =>
                post(
                  `/vendor/price-lists/${listId}/prices/batch`,
                  { update: [{ ...price, id: existing.id }] },
                  owner.headers
                )
              )
            ),
          ])
          expect(creates.map((response) => response.status)).toEqual(prices.map(() => 400))
          expect(updates.map((response) => response.status)).toEqual(prices.map(() => 400))

          expect(await listPrices(listId)).toEqual([existing])
        })

        it("still accepts a valid price with two decimals and a quantity range", async () => {
          const listId = await createList(owner.headers, [
            {
              variant_id: variantA,
              currency_code: "usd",
              amount: 149.9,
              min_quantity: 2,
              max_quantity: 10,
            },
          ])
          expect(await listPrices(listId)).toEqual([
            expect.objectContaining({ amount: 149.9, min_quantity: 2, max_quantity: 10 }),
          ])
        })
      })

      describe("POST /vendor/price-lists/:id/prices/import", () => {
        it("previews create, update and unchanged rows without writing, then saves them", async () => {
          const listId = await createList(owner.headers, [
            { variant_id: variantA, currency_code: "usd", amount: 100 },
            { variant_id: variantB, currency_code: "eur", amount: 40 },
            { variant_id: variantA, currency_code: "eur", amount: 77 },
          ])
          const before = await listPrices(listId)

          const rows: ImportRow[] = [
            { row: 2, sku: "PL-A", currency_code: "USD", amount: 90 },
            { row: 3, variant_id: variantB, currency_code: "usd", amount: "50,5" },
            { row: 4, sku: "PL-A", currency_code: "usd", amount: 80, min_quantity: 10 },
            { row: 5, variant_id: variantB, sku: "PL-A", currency_code: "eur", amount: 40 },
          ]

          const preview = await importRows(listId, rows, true)
          expect(preview.status).toEqual(200)
          expect(preview.data.rows).toEqual([
            { row: 2, status: "update", variant_id: variantA, sku: "PL-A", current_amount: 100 },
            { row: 3, status: "create", variant_id: variantB, sku: "PL-B" },
            { row: 4, status: "create", variant_id: variantA, sku: "PL-A" },
            { row: 5, status: "unchanged", variant_id: variantB, sku: "PL-B", current_amount: 40 },
          ])
          expect(preview.data.summary).toEqual({
            total: 4,
            create: 2,
            update: 1,
            unchanged: 1,
            error: 0,
          })
          expect(await listPrices(listId)).toEqual(before)

          const saved = await importRows(listId, rows, false)
          expect(saved.status).toEqual(200)
          expect(saved.data.rows).toEqual(preview.data.rows)

          const after = await listPrices(listId)
          expect(after).toHaveLength(5)
          expect(after).toEqual(
            expect.arrayContaining([
              expect.objectContaining({ variant_id: variantA, currency_code: "usd", amount: 90, min_quantity: null }),
              expect.objectContaining({ variant_id: variantA, currency_code: "usd", amount: 80, min_quantity: 10 }),
              expect.objectContaining({ variant_id: variantB, currency_code: "usd", amount: 50.5 }),
              expect.objectContaining({ variant_id: variantB, currency_code: "eur", amount: 40 }),
              expect.objectContaining({ variant_id: variantA, currency_code: "eur", amount: 77 }),
            ])
          )
          const updated = after.find(
            (p) => p.variant_id === variantA && p.currency_code === "usd" && p.min_quantity === null
          )
          expect(updated?.id).toEqual(
            before.find((p) => p.variant_id === variantA && p.currency_code === "usd")?.id
          )
        })

        it("treats another store's variant id and SKU like a missing one, and writes nothing", async () => {
          const listId = await createList(owner.headers)
          const rows: ImportRow[] = [
            { row: 2, variant_id: rivalVariant, currency_code: "usd", amount: 10 },
            { row: 3, sku: "PL-X", currency_code: "usd", amount: 10 },
            { row: 4, sku: "YOK-SKU", currency_code: "usd", amount: 10 },
            { row: 5, variant_id: "variant_yok", currency_code: "usd", amount: 10 },
            { row: 6, sku: "PL-A", currency_code: "usd", amount: 10 },
          ]

          const preview = await importRows(listId, rows, true)
          expect(preview.status).toEqual(200)
          expect(preview.data.rows.slice(0, 4)).toEqual([
            { row: 2, status: "error", code: "variant_not_found" },
            { row: 3, status: "error", code: "variant_not_found" },
            { row: 4, status: "error", code: "variant_not_found" },
            { row: 5, status: "error", code: "variant_not_found" },
          ])
          expect(JSON.stringify(preview.data)).not.toContain(rivalVariant)

          const saved = await importRows(listId, rows, false)
          expect(saved.status).toEqual(400)
          expect(saved.data.rows).toEqual(preview.data.rows)
          expect(await listPrices(listId)).toEqual([])

          const rivalList = await createList(rival.headers, [
            { variant_id: rivalVariant, currency_code: "usd", amount: 5 },
          ])
          expect(await listPrices(rivalList)).toHaveLength(1)
        })

        it("answers 404 for another store's price list without echoing the rows", async () => {
          const rivalList = await createList(rival.headers, [
            { variant_id: rivalVariant, currency_code: "usd", amount: 5 },
          ])
          const before = await listPrices(rivalList)

          const responses = await Promise.all(
            [true, false].map((dry_run) =>
              importRows(
                rivalList,
                [{ row: 2, sku: "PL-A", currency_code: "usd", amount: 1 }],
                dry_run
              )
            )
          )
          for (const response of responses) {
            expect(response.status).toEqual(404)
            expect(response.data.rows).toBeUndefined()
            expect(JSON.stringify(response.data)).not.toContain(rivalVariant)
          }
          expect(await listPrices(rivalList)).toEqual(before)
        })

        it("reports each broken row with its own code", async () => {
          const listId = await createList(owner.headers)
          const rows: ImportRow[] = [
            { row: 2, sku: "PL-A", currency_code: "usd", amount: "abc" },
            { row: 3, sku: "PL-A", currency_code: "usd", amount: -1 },
            { row: 4, sku: "PL-A", currency_code: "usd", amount: "1.234" },
            { row: 5, sku: "PL-A", currency_code: "usd", amount: 0 },
            { row: 6, sku: "PL-A", currency_code: "usd", amount: "1.234,50" },
            { row: 7, sku: "PL-A", currency_code: "", amount: 10 },
            { row: 8, sku: "PL-A", currency_code: "xyz", amount: 10 },
            { row: 9, sku: "PL-A", currency_code: "try", amount: 10 },
            { row: 10, sku: "PL-A", currency_code: "usd", amount: 10, min_quantity: 0 },
            { row: 11, sku: "PL-A", currency_code: "usd", amount: 10, max_quantity: "1,5" },
            { row: 12, sku: "PL-A", currency_code: "usd", amount: 10, min_quantity: 5, max_quantity: 2 },
            { row: 13, currency_code: "usd", amount: 10 },
            { row: 14, sku: "  ", variant_id: "", currency_code: "usd", amount: 10 },
          ]

          const preview = await importRows(listId, rows, true)
          expect(preview.status).toEqual(200)
          expect(preview.data.rows.map((r: RowResult) => [r.row, r.status, r.code])).toEqual([
            [2, "error", "invalid_amount"],
            [3, "error", "invalid_amount"],
            [4, "error", "invalid_amount"],
            [5, "error", "invalid_amount"],
            [6, "error", "invalid_amount"],
            [7, "error", "currency_required"],
            [8, "error", "currency_not_supported"],
            [9, "error", "currency_not_supported"],
            [10, "error", "invalid_quantity"],
            [11, "error", "invalid_quantity"],
            [12, "error", "quantity_range"],
            [13, "error", "variant_required"],
            [14, "error", "variant_required"],
          ])
          expect(preview.data.summary.error).toEqual(13)

          const saved = await importRows(listId, rows, false)
          expect(saved.status).toEqual(400)
          expect(await listPrices(listId)).toEqual([])
        })

        it("marks a repeated variant, currency and quantity range as a duplicate", async () => {
          const listId = await createList(owner.headers)
          const rows: ImportRow[] = [
            { row: 2, sku: "PL-A", currency_code: "usd", amount: 10 },
            { row: 3, variant_id: variantA, currency_code: "USD", amount: 11 },
            { row: 4, sku: "PL-A", currency_code: "usd", amount: 12, min_quantity: 2 },
            { row: 5, sku: "PL-A", currency_code: "eur", amount: 13 },
          ]

          const preview = await importRows(listId, rows, true)
          expect(preview.data.rows.map((r: RowResult) => [r.row, r.status, r.code])).toEqual([
            [2, "create", undefined],
            [3, "error", "duplicate_row"],
            [4, "create", undefined],
            [5, "create", undefined],
          ])

          const saved = await importRows(listId, rows, false)
          expect(saved.status).toEqual(400)
          expect(await listPrices(listId)).toEqual([])
        })

        it("rejects an empty file and more than 5000 rows, and accepts 5000", async () => {
          const listId = await createList(owner.headers)

          const empty = await importRows(listId, [], true)
          expect(empty.status).toEqual(400)

          const many = (count: number): ImportRow[] =>
            Array.from({ length: count }, (_, index) => ({
              row: index + 2,
              sku: "PL-A",
              currency_code: "usd",
              amount: 10,
              min_quantity: index + 1,
              max_quantity: index + 1,
            }))

          const tooMany = await importRows(listId, many(5001), true)
          expect(tooMany.status).toEqual(400)

          const max = await importRows(listId, many(5000), true)
          expect(max.status).toEqual(200)
          expect(max.data.summary).toEqual({
            total: 5000,
            create: 5000,
            update: 0,
            unchanged: 0,
            error: 0,
          })
          expect(await listPrices(listId)).toEqual([])
        })

        it("needs price_lists edit: a member with view only gets 403", async () => {
          const listId = await createList(owner.headers)
          const headers = await memberHeaders(SellerRole.ACCOUNTING)

          const listed = await api.get(`/vendor/price-lists/${listId}`, headers)
          expect(listed.status).toEqual(200)

          const response = await importRows(
            listId,
            [{ row: 2, sku: "PL-A", currency_code: "usd", amount: 10 }],
            true,
            headers
          )
          expect(response.status).toEqual(403)
          expect(await listPrices(listId)).toEqual([])
        })
      })
    })
  },
})
