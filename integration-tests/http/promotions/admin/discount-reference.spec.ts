import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { IRegionModuleService, MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { adminHeaders, createAdminUser } from "../../../helpers/create-admin-user"
import { createSellerUser } from "../../../helpers/create-seller-user"
import { createVendorProduct } from "../../../helpers/create-product"
import { setStoreCurrencies } from "../../../helpers/store-currencies"

jest.setTimeout(120000)

const CODE = "discount_reference_history_incomplete"

medusaIntegrationTestRunner({
    testSuite: ({ getContainer, api, dbConnection }) => {
        // The admin is held to the same 10-day rule (user decision 2026-12-08).
        describe("Admin - product discounts need ten days of price history", () => {
            let appContainer: MedusaContainer
            let productId: string
            let variantId: string

            beforeAll(async () => {
                appContainer = getContainer()
                await createAdminUser(dbConnection, adminHeaders, appContainer)
            })

            beforeEach(async () => {
                await setStoreCurrencies(appContainer, ["usd"])
                await appContainer
                    .resolve<IRegionModuleService>(Modules.REGION)
                    .createRegions({ name: "Admin History Region", currency_code: "usd", countries: ["us"] })
                const seller = await createSellerUser(appContainer, {
                    email: "admin-history-seller@test.com",
                    name: "Admin History Store",
                    autoApprove: true,
                })
                const product = await createVendorProduct(api, seller.headers, {
                    title: "Admin fresh product",
                    variants: [{ title: "Default", sku: `AFRESH-${Date.now()}`, prices: [{ amount: 2000, currency_code: "usd" }] }],
                })
                productId = product.id
                const { data } = await appContainer.resolve(ContainerRegistrationKeys.QUERY).graph({
                    entity: "product_variant",
                    fields: ["id"],
                    filters: { product_id: productId },
                })
                variantId = data[0].id
            })

            // createAdminUser adds the token to adminHeaders, so the copy is taken per request.
            const trAdmin = (): { headers: Record<string, string> } => ({
                headers: { ...adminHeaders.headers, "accept-language": "tr" },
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

            it("refuses an admin promotion on a product without ten tracked days", async () => {
                const response = await refusal(
                    api.post(
                        `/admin/promotions`,
                        {
                            code: "ADMIN-HISTORY",
                            type: "standard",
                            status: "active",
                            application_method: {
                                type: "percentage",
                                value: 10,
                                target_type: "items",
                                allocation: "each",
                                max_quantity: 1,
                                target_rules: [{ attribute: "items.product.id", operator: "in", values: [productId] }],
                            },
                        },
                        trAdmin()
                    )
                )

                expect(response.status).toEqual(400)
                expect(response.data.code).toEqual(CODE)
                expect(response.data.message).toContain("Admin fresh product: eksik gün 10")
            })

            it("refuses an admin sale price list on such a product", async () => {
                const response = await refusal(
                    api.post(
                        `/admin/price-lists`,
                        {
                            title: "Admin sale",
                            description: "Admin sale",
                            type: "sale",
                            status: "active",
                            prices: [{ variant_id: variantId, currency_code: "usd", amount: 1500 }],
                        },
                        adminHeaders
                    )
                )

                expect(response.status).toEqual(400)
                expect(response.data.code).toEqual(CODE)
            })
        })
    },
})
