import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
    IPricingModuleService,
    IRegionModuleService,
    ISalesChannelModuleService,
    MedusaContainer,
    SalesChannelDTO,
} from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, PriceListStatus, PriceListType } from "@medusajs/framework/utils"
import { ProductDTO } from "@mercurjs/types"
import { getIstanbulDateString, ReferencePriceEntry } from "@acme/api/src/lib/reference-price"
import { VARIANT_PRICE_HISTORY_MODULE } from "@acme/api/src/modules/variant-price-history"
import VariantPriceHistoryService from "@acme/api/src/modules/variant-price-history/service"
import { createSellerUser } from "../../../helpers/create-seller-user"
import { createShippingProfile } from "../../../helpers/create-shipping-profile"
import {
    generatePublishableKey,
    generateStoreHeaders,
} from "../../../helpers/create-admin-user"
import { createVendorProduct } from "../../../helpers/create-product"
import { approveSeller } from "../../../helpers/split-order-checkout"

jest.setTimeout(180000)

type RequestHeaders = { headers: Record<string, string> }

function shiftDay(date: string, days: number): string {
    const result = new Date(`${date}T00:00:00.000Z`)
    result.setUTCDate(result.getUTCDate() + days)
    return result.toISOString().slice(0, 10)
}

medusaIntegrationTestRunner({
    testSuite: ({ getContainer, api }) => {
        describe("Store - reference price of a price list sale", () => {
            let appContainer: MedusaContainer
            let storeHeaders: RequestHeaders
            let salesChannel: SalesChannelDTO
            let product: ProductDTO
            let sellerId: string
            let variantId: string
            let priceSetId: string

            const today = (): string => getIstanbulDateString(new Date())

            const seedSnapshots = async (fromOffset: number, toOffset: number, amount: number): Promise<void> => {
                const service = appContainer.resolve<VariantPriceHistoryService>(VARIANT_PRICE_HISTORY_MODULE)
                const rows = []
                for (let offset = fromOffset; offset <= toOffset; offset++) {
                    rows.push({
                        variant_id: variantId,
                        seller_id: sellerId,
                        currency_code: "usd",
                        amount,
                        captured_date: shiftDay(today(), offset),
                    })
                }
                await service.createVariantPriceSnapshots(rows)
            }

            const createPriceList = async (type: PriceListType, amount: number, startsAt?: Date): Promise<void> => {
                await appContainer.resolve<IPricingModuleService>(Modules.PRICING).createPriceLists([
                    {
                        title: `${type} list`,
                        description: `${type} list`,
                        type,
                        status: PriceListStatus.ACTIVE,
                        starts_at: startsAt,
                        prices: [{ amount, currency_code: "usd", price_set_id: priceSetId }],
                    },
                ])
            }

            const getReference = async (): Promise<ReferencePriceEntry | undefined> => {
                const response = await api.get(
                    `/store/products/${product.id}/promotions?country_code=us`,
                    storeHeaders
                )
                const referencePrices: Record<string, ReferencePriceEntry> = response.data.reference_prices
                return referencePrices[variantId]
            }

            beforeAll(async () => {
                appContainer = getContainer()
            })

            beforeEach(async () => {
                const apiKey = await generatePublishableKey(appContainer)
                storeHeaders = generateStoreHeaders({ publishableKey: apiKey })
                salesChannel = await appContainer
                    .resolve<ISalesChannelModuleService>(Modules.SALES_CHANNEL)
                    .createSalesChannels({ name: "Reference Store" })
                await appContainer
                    .resolve<IRegionModuleService>(Modules.REGION)
                    .createRegions({ name: "Reference Region", currency_code: "usd", countries: ["us"] })

                const sellerResult = await createSellerUser(appContainer, {
                    email: "reference-seller@test.com",
                    name: "reference-seller",
                })
                await approveSeller(appContainer, sellerResult.seller.id)
                sellerId = sellerResult.seller.id
                const stockLocation = (
                    await api.post(`/vendor/stock-locations`, { name: "Reference WH" }, sellerResult.headers)
                ).data.stock_location
                await api.post(
                    `/vendor/stock-locations/${stockLocation.id}/sales-channels`,
                    { add: [salesChannel.id] },
                    sellerResult.headers
                )
                const shippingProfile = await createShippingProfile(
                    appContainer,
                    { name: "Reference SP" },
                    { seller_id: sellerId }
                )
                product = await createVendorProduct(api, sellerResult.headers, {
                    title: "Reference product",
                    variants: [
                        {
                            title: "Default",
                            sku: `REF-${Date.now()}`,
                            prices: [{ amount: 2000, currency_code: "usd" }],
                            inventory: [{ location_id: stockLocation.id, quantity: 10 }],
                        },
                    ],
                    extra: { shipping_profile_id: shippingProfile.id },
                })

                const { data: variants } = await appContainer
                    .resolve(ContainerRegistrationKeys.QUERY)
                    .graph({
                        entity: "product_variant",
                        fields: ["id", "price_set.id"],
                        filters: { product_id: product.id },
                    })
                variantId = variants[0].id
                priceSetId = variants[0].price_set.id
            })

            it("measures a running sale against the ten days before it, not its own sale price", async () => {
                await seedSnapshots(-10, -1, 2000)
                await seedSnapshots(0, 0, 1500)
                await createPriceList(PriceListType.SALE, 1500)

                expect(await getReference()).toEqual({ amount: 2000, has_full_history: true })
            })

            it("gives no full history to a product tracked for fewer than ten days before the sale", async () => {
                await seedSnapshots(-3, -1, 2000)
                await seedSnapshots(0, 0, 1500)
                await createPriceList(PriceListType.SALE, 1500)

                expect(await getReference()).toEqual({ amount: 2000, has_full_history: false })
            })

            it("treats an override price as no sale and keeps the rolling ten-day floor", async () => {
                await seedSnapshots(-10, -1, 2000)
                await seedSnapshots(0, 0, 1500)
                await createPriceList(PriceListType.OVERRIDE, 1500)

                expect(await getReference()).toEqual({ amount: 1500, has_full_history: true })
            })

            it("ignores a sale that has not started yet", async () => {
                await seedSnapshots(-10, -1, 2000)
                await seedSnapshots(0, 0, 1800)
                await createPriceList(PriceListType.SALE, 1500, new Date(Date.now() + 3 * 24 * 60 * 60 * 1000))

                expect(await getReference()).toEqual({ amount: 1800, has_full_history: true })
            })
        })
    },
})
