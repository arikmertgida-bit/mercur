import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
    IProductModuleService,
    IRegionModuleService,
    MedusaContainer,
} from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, ProductStatus } from "@medusajs/framework/utils"
import snapshotVariantPricesJob, {
    loadPublishedProductPage,
} from "@acme/api/src/jobs/snapshot-variant-prices"
import { getIstanbulDateString } from "@acme/api/src/lib/reference-price"
import { VARIANT_PRICE_HISTORY_MODULE } from "@acme/api/src/modules/variant-price-history"
import VariantPriceHistoryService from "@acme/api/src/modules/variant-price-history/service"
import { createSellerUser } from "../../../helpers/create-seller-user"
import { createShippingProfile } from "../../../helpers/create-shipping-profile"
import { createVendorProduct } from "../../../helpers/create-product"
import { approveSeller } from "../../../helpers/split-order-checkout"

jest.setTimeout(180000)

medusaIntegrationTestRunner({
    testSuite: ({ getContainer, api }) => {
        describe("Daily price snapshot job on the real database", () => {
            let appContainer: MedusaContainer
            let productIds: string[]

            beforeAll(async () => {
                appContainer = getContainer()
            })

            beforeEach(async () => {
                await appContainer
                    .resolve<IRegionModuleService>(Modules.REGION)
                    .createRegions({ name: "Snapshot Region", currency_code: "usd", countries: ["us"] })

                const sellerResult = await createSellerUser(appContainer, {
                    email: "snapshot-seller@test.com",
                    name: "snapshot-seller",
                })
                await approveSeller(appContainer, sellerResult.seller.id)
                const stockLocation = (
                    await api.post(`/vendor/stock-locations`, { name: "Snapshot WH" }, sellerResult.headers)
                ).data.stock_location
                const shippingProfile = await createShippingProfile(
                    appContainer,
                    { name: "Snapshot SP" },
                    { seller_id: sellerResult.seller.id }
                )

                const products = await Promise.all(
                    [1000, 2000, 3000].map((amount, index) =>
                        createVendorProduct(api, sellerResult.headers, {
                            title: `Snapshot product ${index}`,
                            variants: [
                                {
                                    title: "Default",
                                    sku: `SNAP-${index}-${Date.now()}`,
                                    prices: [{ amount, currency_code: "usd" }],
                                    inventory: [{ location_id: stockLocation.id, quantity: 5 }],
                                },
                            ],
                            extra: { shipping_profile_id: shippingProfile.id },
                        })
                    )
                )
                productIds = products.map((product) => product.id)
                await appContainer
                    .resolve<IProductModuleService>(Modules.PRODUCT)
                    .updateProducts({ id: productIds }, { status: ProductStatus.PUBLISHED })
                productIds.sort()
            })

            it("reads the page after a given id, in id order, straight from the database", async () => {
                const query = appContainer.resolve(ContainerRegistrationKeys.QUERY)

                const firstPage = await loadPublishedProductPage(query, null)
                const afterFirst = await loadPublishedProductPage(query, productIds[0])

                expect(firstPage.map((row) => row.id)).toEqual(productIds)
                expect(afterFirst.map((row) => row.id)).toEqual(productIds.slice(1))
                expect(afterFirst[0].sellers?.length).toBe(1)
            })

            it("records every published variant once for the day and never twice on a repeat run", async () => {
                const service = appContainer.resolve<VariantPriceHistoryService>(VARIANT_PRICE_HISTORY_MODULE)
                const capturedDate = getIstanbulDateString(new Date())

                await snapshotVariantPricesJob(appContainer)
                const first = await service.listVariantPriceSnapshots({ captured_date: capturedDate })

                await snapshotVariantPricesJob(appContainer)
                const second = await service.listVariantPriceSnapshots({ captured_date: capturedDate })

                expect(first.map((row) => Number(row.amount)).sort()).toEqual([1000, 2000, 3000])
                expect(second).toHaveLength(3)
            })
        })
    },
})
