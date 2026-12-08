import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ICustomerModuleService, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createSellerUser } from "../../../helpers/create-seller-user"
import { createVendorProduct } from "../../../helpers/create-product"
import { seedPriceHistory } from "../../../helpers/price-history"
import { setStoreCurrencies } from "../../../helpers/store-currencies"

jest.setTimeout(120000)

type RequestHeaders = { headers: Record<string, string> }

const DAY = 24 * 60 * 60 * 1000
const CODE = "discount_reference_history_incomplete"

medusaIntegrationTestRunner({
    testSuite: ({ getContainer, api }) => {
        // 10-day reference price rule (5g-2) on a sale price list everyone sees.
        describe("Vendor - sale price lists need ten days of price history", () => {
            let appContainer: MedusaContainer
            let headers: RequestHeaders
            let freshVariantId: string
            let freshSku: string
            let trackedVariantId: string

            beforeAll(async () => {
                appContainer = getContainer()
            })

            const variantOf = async (productId: string): Promise<string> => {
                const { data } = await appContainer.resolve(ContainerRegistrationKeys.QUERY).graph({
                    entity: "product_variant",
                    fields: ["id"],
                    filters: { product_id: productId },
                })
                return data[0].id
            }

            beforeEach(async () => {
                await setStoreCurrencies(appContainer, ["usd"])
                const seller = await createSellerUser(appContainer, {
                    email: "list-history-seller@test.com",
                    name: "List History Store",
                    autoApprove: true,
                })
                headers = seller.headers

                freshSku = `LFRESH-${Date.now()}`
                const fresh = await createVendorProduct(api, headers, {
                    title: "Fresh list product",
                    variants: [{ title: "Default", sku: freshSku, prices: [{ amount: 2000, currency_code: "usd" }] }],
                })
                const tracked = await createVendorProduct(api, headers, {
                    title: "Tracked list product",
                    variants: [{ title: "Default", sku: `LTRACKED-${Date.now()}`, prices: [{ amount: 2000, currency_code: "usd" }] }],
                })
                freshVariantId = await variantOf(fresh.id)
                trackedVariantId = await variantOf(tracked.id)
                await seedPriceHistory(appContainer, { variantIds: [trackedVariantId] })
            })

            const listBody = (variantIds: string[], extra: Record<string, unknown> = {}): Record<string, unknown> => ({
                title: "Sale",
                description: "Sale",
                type: "sale",
                status: "active",
                prices: variantIds.map((variant_id) => ({ variant_id, currency_code: "usd", amount: 1500 })),
                ...extra,
            })

            const refusal = async (request: Promise<unknown>): Promise<{ status: number; data: { code: string; message: string } }> => {
                const error = await request.then(
                    () => {
                        throw new Error("expected the request to be refused")
                    },
                    (rejected: { response: { status: number; data: { code: string; message: string } } }) => rejected
                )
                return error.response
            }

            it("refuses a sale on a product without ten tracked days", async () => {
                const response = await refusal(api.post(`/vendor/price-lists`, listBody([freshVariantId]), headers))

                expect(response.status).toEqual(400)
                expect(response.data.code).toEqual(CODE)
                expect(response.data.message).toContain("Fresh list product")
            })

            it("accepts the sale once the product has ten tracked days", async () => {
                const response = await api.post(`/vendor/price-lists`, listBody([trackedVariantId]), headers)

                expect(response.status).toEqual(201)
            })

            it("does not count an override or a customer-group list as a discount", async () => {
                const override = await api.post(
                    `/vendor/price-lists`,
                    listBody([freshVariantId], { type: "override" }),
                    headers
                )
                expect(override.status).toEqual(201)

                const [group] = await appContainer
                    .resolve<ICustomerModuleService>(Modules.CUSTOMER)
                    .createCustomerGroups([{ name: "History VIP" }])
                const grouped = await api.post(
                    `/vendor/price-lists`,
                    listBody([freshVariantId], { rules: { "customer.groups.id": [group.id] } }),
                    headers
                )
                expect(grouped.status).toEqual(201)
            })

            it("checks a draft list when it is switched on", async () => {
                const draft = (await api.post(`/vendor/price-lists`, listBody([freshVariantId], { status: "draft" }), headers))
                    .data.price_list

                const response = await refusal(api.post(`/vendor/price-lists/${draft.id}`, { status: "active" }, headers))
                expect(response.data.code).toEqual(CODE)
            })

            it("measures a list that starts later against the ten days before its start", async () => {
                const late = await api.post(
                    `/vendor/price-lists`,
                    listBody([freshVariantId], { starts_at: new Date(Date.now() + 11 * DAY).toISOString() }),
                    headers
                )
                expect(late.status).toEqual(201)

                const response = await refusal(
                    api.post(`/vendor/price-lists/${late.data.price_list.id}`, { starts_at: new Date().toISOString() }, headers)
                )
                expect(response.data.code).toEqual(CODE)
            })

            it("refuses a price added later to a running sale", async () => {
                const list = (await api.post(`/vendor/price-lists`, listBody([trackedVariantId]), headers)).data.price_list

                const response = await refusal(
                    api.post(
                        `/vendor/price-lists/${list.id}/prices/batch`,
                        { create: [{ variant_id: freshVariantId, currency_code: "usd", amount: 1500 }] },
                        headers
                    )
                )
                expect(response.data.code).toEqual(CODE)
            })

            it("refuses the same price from a CSV save, not from its preview", async () => {
                const list = (await api.post(`/vendor/price-lists`, listBody([trackedVariantId]), headers)).data.price_list
                const rows = [{ row: 2, sku: freshSku, currency_code: "usd", amount: 1500 }]

                const preview = await api.post(
                    `/vendor/price-lists/${list.id}/prices/import`,
                    { rows, dry_run: true },
                    headers
                )
                expect(preview.status).toEqual(200)

                const response = await refusal(
                    api.post(`/vendor/price-lists/${list.id}/prices/import`, { rows, dry_run: false }, headers)
                )
                expect(response.data.code).toEqual(CODE)
            })
        })
    },
})
