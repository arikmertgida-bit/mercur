import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { IRegionModuleService, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { createSellerUser } from "../../../helpers/create-seller-user"
import { createVendorProduct } from "../../../helpers/create-product"
import { seedProductPriceHistory } from "../../../helpers/price-history"

jest.setTimeout(120000)

type RequestHeaders = { headers: Record<string, string> }

const DAY = 24 * 60 * 60 * 1000
const CODE = "discount_reference_history_incomplete"

medusaIntegrationTestRunner({
    testSuite: ({ getContainer, api }) => {
        // 10-day reference price rule (5g-2): a product discount needs a
        // tracked price on each of the ten days before it starts.
        describe("Vendor - product discounts need ten days of price history", () => {
            let appContainer: MedusaContainer
            let headers: RequestHeaders
            let trHeaders: RequestHeaders
            let freshProductId: string
            let trackedProductId: string

            beforeAll(async () => {
                appContainer = getContainer()
            })

            beforeEach(async () => {
                await appContainer
                    .resolve<IRegionModuleService>(Modules.REGION)
                    .createRegions({ name: "History Region", currency_code: "usd", countries: ["us"] })
                const seller = await createSellerUser(appContainer, {
                    email: "history-seller@test.com",
                    name: "History Store",
                    autoApprove: true,
                })
                headers = seller.headers
                trHeaders = { headers: { ...seller.headers.headers, "accept-language": "tr" } }

                const fresh = await createVendorProduct(api, headers, {
                    title: "Fresh product",
                    variants: [{ title: "Default", sku: `FRESH-${Date.now()}`, prices: [{ amount: 2000, currency_code: "usd" }] }],
                })
                const tracked = await createVendorProduct(api, headers, {
                    title: "Tracked product",
                    variants: [{ title: "Default", sku: `TRACKED-${Date.now()}`, prices: [{ amount: 2000, currency_code: "usd" }] }],
                })
                freshProductId = fresh.id
                trackedProductId = tracked.id
                await seedProductPriceHistory(appContainer, [trackedProductId])
            })

            const reserveCode = async (): Promise<string> =>
                (await api.get(`/vendor/promotions/generate-code`, headers)).data.code_reservation_token

            const promotionBody = async (
                productIds: string[],
                extra: Record<string, unknown> = {},
                method: Record<string, unknown> = { type: "percentage", value: 10 }
            ): Promise<Record<string, unknown>> => ({
                code_reservation_token: await reserveCode(),
                type: "standard",
                status: "active",
                application_method: {
                    ...method,
                    target_type: "items",
                    allocation: "each",
                    max_quantity: 1,
                    target_rules: [{ attribute: "items.product.id", operator: "in", values: productIds }],
                },
                ...extra,
            })

            const createCampaign = async (startsInDays: number): Promise<string> =>
                (
                    await api.post(
                        `/vendor/campaigns`,
                        {
                            name: `Campaign ${startsInDays}`,
                            campaign_identifier: `campaign-${startsInDays}-${Date.now()}`,
                            starts_at: new Date(Date.now() + startsInDays * DAY).toISOString(),
                            ends_at: new Date(Date.now() + (startsInDays + 30) * DAY).toISOString(),
                        },
                        headers
                    )
                ).data.campaign.id

            const refusal = async (request: Promise<unknown>): Promise<{ status: number; data: { code: string; message: string } }> => {
                const error = await request.then(
                    () => {
                        throw new Error("expected the request to be refused")
                    },
                    (rejected: { response: { status: number; data: { code: string; message: string } } }) => rejected
                )
                return error.response
            }

            it("refuses a percentage discount on a product without ten tracked days, in the panel's language", async () => {
                const response = await refusal(api.post(`/vendor/promotions`, await promotionBody([freshProductId]), trHeaders))

                expect(response.status).toEqual(400)
                expect(response.data.code).toEqual(CODE)
                expect(response.data.message).toContain("Bu indirim henüz kaydedilemez")
                expect(response.data.message).toContain("Fresh product: eksik gün 10")
            })

            it("answers in English without a panel language", async () => {
                const response = await refusal(api.post(`/vendor/promotions`, await promotionBody([freshProductId]), headers))

                expect(response.status).toEqual(400)
                expect(response.data.code).toEqual(CODE)
                expect(response.data.message).toContain("Fresh product: missing days 10")
            })

            it("never names another seller's product, and leaves it to the ownership check", async () => {
                const rival = await createSellerUser(appContainer, {
                    email: "history-rival@test.com",
                    name: "Rival Store",
                    autoApprove: true,
                })
                const rivalProduct = await createVendorProduct(api, rival.headers, {
                    title: "Rival secret product",
                    variants: [{ title: "Default", sku: `RIVAL-${Date.now()}`, prices: [{ amount: 2000, currency_code: "usd" }] }],
                })

                const mixed = await refusal(
                    api.post(`/vendor/promotions`, await promotionBody([freshProductId, rivalProduct.id]), headers)
                )
                expect(mixed.data.code).toEqual(CODE)
                expect(mixed.data.message).toContain("Fresh product")
                expect(mixed.data.message).not.toContain("Rival secret product")

                const foreign = await refusal(api.post(`/vendor/promotions`, await promotionBody([rivalProduct.id]), headers))
                expect(foreign.status).toEqual(400)
                expect(foreign.data.code).toEqual("promotion_product_not_owned")
            })

            it("refuses an amount discount the same way", async () => {
                const body = await promotionBody([freshProductId], {}, { type: "fixed", value: 100, currency_code: "usd" })
                const response = await refusal(api.post(`/vendor/promotions`, body, headers))

                expect(response.data.code).toEqual(CODE)
            })

            it("accepts the discount once the product has ten tracked days", async () => {
                const response = await api.post(`/vendor/promotions`, await promotionBody([trackedProductId]), headers)

                expect(response.status).toEqual(200)
            })

            it("leaves order discounts and category-style rules to the storefront", async () => {
                const order = await api.post(
                    `/vendor/promotions`,
                    {
                        code_reservation_token: await reserveCode(),
                        type: "standard",
                        status: "active",
                        application_method: { type: "percentage", target_type: "order", allocation: "across", value: 10 },
                    },
                    headers
                )
                expect(order.status).toEqual(200)

                const body = await promotionBody([])
                const ruleBased = await api.post(
                    `/vendor/promotions`,
                    {
                        ...body,
                        application_method: {
                            type: "percentage",
                            value: 10,
                            target_type: "items",
                            allocation: "each",
                            max_quantity: 1,
                            target_rules: [{ attribute: "items.product.tags.id", operator: "in", values: ["ptag_any"] }],
                        },
                    },
                    headers
                )
                expect(ruleBased.status).toEqual(200)
            })

            it("checks a draft when it is switched on", async () => {
                const draft = (
                    await api.post(`/vendor/promotions`, await promotionBody([freshProductId], { status: "draft" }), headers)
                ).data.promotion

                const response = await refusal(api.post(`/vendor/promotions/${draft.id}`, { status: "active" }, headers))
                expect(response.data.code).toEqual(CODE)
            })

            it("measures a campaign that starts later against the ten days before its start", async () => {
                const late = await createCampaign(11)
                const accepted = await api.post(
                    `/vendor/promotions`,
                    await promotionBody([freshProductId], { campaign_id: late }),
                    headers
                )
                expect(accepted.status).toEqual(200)

                const soon = await createCampaign(5)
                const refused = await refusal(
                    api.post(`/vendor/promotions`, await promotionBody([freshProductId], { campaign_id: soon }), headers)
                )
                expect(refused.data.code).toEqual(CODE)
            })

            it("refuses a product added later to a running discount", async () => {
                const promotion = (await api.post(`/vendor/promotions`, await promotionBody([trackedProductId]), headers)).data
                    .promotion

                const response = await refusal(
                    api.post(
                        `/vendor/promotions/${promotion.id}/target-rules/batch`,
                        { create: [{ attribute: "items.product.id", operator: "in", values: [freshProductId] }] },
                        headers
                    )
                )
                expect(response.data.code).toEqual(CODE)
            })

            it("checks the discounts of a campaign whose start is brought forward", async () => {
                const campaignId = await createCampaign(11)
                await api.post(`/vendor/promotions`, await promotionBody([freshProductId], { campaign_id: campaignId }), headers)

                const response = await refusal(
                    api.post(`/vendor/campaigns/${campaignId}`, { starts_at: new Date().toISOString() }, headers)
                )
                expect(response.data.code).toEqual(CODE)
            })

            it("checks a discount moved into a campaign that starts sooner", async () => {
                const late = await createCampaign(11)
                const promotion = (
                    await api.post(`/vendor/promotions`, await promotionBody([freshProductId], { campaign_id: late }), headers)
                ).data.promotion
                const now = await createCampaign(0)

                const response = await refusal(
                    api.post(`/vendor/campaigns/${now}/promotions`, { add: [promotion.id] }, headers)
                )
                expect(response.data.code).toEqual(CODE)
            })

            it("checks a discount taken out of its campaign in bulk, like one taken out on its own", async () => {
                const late = await createCampaign(11)
                const promotion = (
                    await api.post(`/vendor/promotions`, await promotionBody([freshProductId], { campaign_id: late }), headers)
                ).data.promotion

                const single = await refusal(api.post(`/vendor/promotions/${promotion.id}`, { campaign_id: null }, headers))
                expect(single.data.code).toEqual(CODE)

                const bulk = await refusal(
                    api.post(`/vendor/campaigns/${late}/promotions`, { remove: [promotion.id] }, headers)
                )
                expect(bulk.data.code).toEqual(CODE)

                const after = await api.get(`/vendor/promotions/${promotion.id}?fields=campaign_id`, headers)
                expect(after.data.promotion.campaign_id).toEqual(late)
            })

            it("lets a discount with ten tracked days leave its campaign in bulk", async () => {
                const late = await createCampaign(11)
                const promotion = (
                    await api.post(`/vendor/promotions`, await promotionBody([trackedProductId], { campaign_id: late }), headers)
                ).data.promotion

                const response = await api.post(`/vendor/campaigns/${late}/promotions`, { remove: [promotion.id] }, headers)
                expect(response.status).toEqual(200)

                const after = await api.get(`/vendor/promotions/${promotion.id}?fields=campaign_id`, headers)
                expect(after.data.promotion.campaign_id).toBeNull()
            })
        })
    },
})
