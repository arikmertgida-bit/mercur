import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
    ICustomerModuleService,
    IRegionModuleService,
    ISalesChannelModuleService,
    MedusaContainer,
    RegionDTO,
    SalesChannelDTO,
} from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { ProductDTO, SellerDTO } from "@mercurjs/types"
import { createSellerUser } from "../../../helpers/create-seller-user"
import { syncTestCustomFields } from "../../../helpers/custom-fields"
import { createShippingProfile } from "../../../helpers/create-shipping-profile"
import { createCustomerUser } from "../../../helpers/create-customer-user"
import { generatePublishableKey, generateStoreHeaders } from "../../../helpers/create-admin-user"
import { createVendorProduct } from "../../../helpers/create-product"

jest.setTimeout(120000)

type RequestHeaders = { headers: Record<string, string> }
type StockLocationSeed = { id: string }
type OrderWithItems = { id: string; items: { id: string; quantity: number }[] }

medusaIntegrationTestRunner({
    testSuite: ({ getContainer, api }) => {
        describe("Vendor - Returns", () => {
            let appContainer: MedusaContainer
            let _seller1: SellerDTO
            let seller1Headers: RequestHeaders
            let _seller2: SellerDTO
            let seller2Headers: RequestHeaders
            let storeHeaders: RequestHeaders
            let publicHeaders: RequestHeaders
            let otherCustomerHeaders: RequestHeaders
            let customerId: string
            let returnShippingOptionId: string
            let seller2ReturnShippingOptionId: string
            let region: RegionDTO
            let salesChannel: SalesChannelDTO
            let product1: ProductDTO
            let product2: ProductDTO
            let stockLocation1: StockLocationSeed
            let stockLocation2: StockLocationSeed

            beforeAll(async () => {
                appContainer = getContainer()
            })

            beforeEach(async () => {
                // Vendor return lists read the return custom fields (vendor_seen_at).
                await syncTestCustomFields(appContainer)
                // Create first seller
                const seller1Result = await createSellerUser(appContainer, {
                    email: "returnsseller1@test.com",
                    name: "Returns Seller 1",
                })
                _seller1 = seller1Result.seller
                seller1Headers = seller1Result.headers

                // Create second seller
                const seller2Result = await createSellerUser(appContainer, {
                    email: "returnsseller2@test.com",
                    name: "Returns Seller 2",
                })
                _seller2 = seller2Result.seller
                seller2Headers = seller2Result.headers

                // Create customer
                const customerResult = await createCustomerUser(appContainer, {
                    email: "returnscustomer@test.com",
                    first_name: "Returns",
                    last_name: "Customer",
                })

                customerId = customerResult.customer.id
                const otherCustomerResult = await createCustomerUser(appContainer, {
                    email: "returnsother@test.com",
                })
                const customerModule = appContainer.resolve<ICustomerModuleService>(Modules.CUSTOMER)
                await customerModule.updateCustomers(customerId, { has_account: true })
                await customerModule.updateCustomers(otherCustomerResult.customer.id, { has_account: true })

                const apiKey = await generatePublishableKey(appContainer)
                publicHeaders = generateStoreHeaders({ publishableKey: apiKey })
                storeHeaders = { headers: { ...publicHeaders.headers, ...customerResult.headers.headers } }
                otherCustomerHeaders = {
                    headers: { ...publicHeaders.headers, ...otherCustomerResult.headers.headers },
                }

                // Create sales channel
                const salesChannelModule = appContainer.resolve<ISalesChannelModuleService>(Modules.SALES_CHANNEL)
                salesChannel = await salesChannelModule.createSalesChannels({
                    name: "Returns Test Store",
                })

                // Create region
                const regionModule = appContainer.resolve<IRegionModuleService>(Modules.REGION)
                region = await regionModule.createRegions({
                    name: "Returns Test Region",
                    currency_code: "usd",
                    countries: ["us"],
                })

                // Link payment provider to region
                const link = appContainer.resolve(ContainerRegistrationKeys.LINK)
                await link.create({
                    [Modules.REGION]: { region_id: region.id },
                    [Modules.PAYMENT]: { payment_provider_id: "pp_system_default" },
                })

                // Create shipping prerequisites for seller 1
                const shippingPrerequisites1 = await createShippingPrerequisites(seller1Headers, "retSeller1")
                stockLocation1 = shippingPrerequisites1.stockLocation

                // Create shipping option for seller 1
                await api.post(
                    `/vendor/shipping-options`,
                    {
                        name: "Returns Seller 1 Shipping",
                        service_zone_id: shippingPrerequisites1.serviceZone.id,
                        shipping_profile_id: shippingPrerequisites1.shippingProfile.id,
                        provider_id: "manual_manual",
                        price_type: "flat",
                        type: {
                            label: "Standard",
                            description: "Standard shipping",
                            code: "standard",
                        },
                        prices: [{ currency_code: "usd", amount: 500 }],
                        rules: [
                            {
                                attribute: "enabled_in_store",
                                value: "true",
                                operator: "eq",
                            },
                        ],
                    },
                    seller1Headers
                )

                const returnOptionResponse = await api.post(
                    `/vendor/shipping-options`,
                    {
                        name: "Returns Seller 1 Return Shipping",
                        service_zone_id: shippingPrerequisites1.serviceZone.id,
                        shipping_profile_id: shippingPrerequisites1.shippingProfile.id,
                        provider_id: "manual_manual",
                        price_type: "flat",
                        type: {
                            label: "Return",
                            description: "Return shipping",
                            code: "return",
                        },
                        prices: [{ currency_code: "usd", amount: 0 }],
                        rules: [
                            { attribute: "enabled_in_store", value: "true", operator: "eq" },
                            { attribute: "is_return", value: "true", operator: "eq" },
                        ],
                    },
                    seller1Headers
                )
                returnShippingOptionId = returnOptionResponse.data.shipping_option.id

                // Create product for seller 1, with pricing + inventory on the variant.
                product1 = await createVendorProduct(api, seller1Headers, {
                    title: "Returns Product 1",
                    variants: [
                        {
                            title: "Default",
                            sku: "RET-SELLER1-S",
                            prices: [{ currency_code: "usd", amount: 2000 }],
                            inventory: [
                                {
                                    location_id: shippingPrerequisites1.stockLocation.id,
                                    quantity: 100,
                                },
                            ],
                        },
                    ],
                    extra: { shipping_profile_id: shippingPrerequisites1.shippingProfile.id },
                })
                await api.post(
                    `/vendor/sales-channels/${salesChannel.id}/products`,
                    { add: [product1.id] },
                    seller1Headers
                )

                // Create shipping prerequisites for seller 2
                const shippingPrerequisites2 = await createShippingPrerequisites(seller2Headers, "retSeller2")
                stockLocation2 = shippingPrerequisites2.stockLocation

                // Create shipping option for seller 2
                await api.post(
                    `/vendor/shipping-options`,
                    {
                        name: "Returns Seller 2 Shipping",
                        service_zone_id: shippingPrerequisites2.serviceZone.id,
                        shipping_profile_id: shippingPrerequisites2.shippingProfile.id,
                        provider_id: "manual_manual",
                        price_type: "flat",
                        type: {
                            label: "Standard",
                            description: "Standard shipping",
                            code: "standard",
                        },
                        prices: [{ currency_code: "usd", amount: 600 }],
                        rules: [
                            {
                                attribute: "enabled_in_store",
                                value: "true",
                                operator: "eq",
                            },
                        ],
                    },
                    seller2Headers
                )

                seller2ReturnShippingOptionId = (
                    await api.post(
                        `/vendor/shipping-options`,
                        {
                            name: "Returns Seller 2 Return Shipping",
                            service_zone_id: shippingPrerequisites2.serviceZone.id,
                            shipping_profile_id: shippingPrerequisites2.shippingProfile.id,
                            provider_id: "manual_manual",
                            price_type: "flat",
                            type: {
                                label: "Return",
                                description: "Return shipping",
                                code: "return",
                            },
                            prices: [{ currency_code: "usd", amount: 0 }],
                            rules: [
                                { attribute: "enabled_in_store", value: "true", operator: "eq" },
                                { attribute: "is_return", value: "true", operator: "eq" },
                            ],
                        },
                        seller2Headers
                    )
                ).data.shipping_option.id

                // Create product for seller 2, with pricing + inventory on the variant.
                product2 = await createVendorProduct(api, seller2Headers, {
                    title: "Returns Product 2",
                    variants: [
                        {
                            title: "Default",
                            sku: "RET-SELLER2-RED",
                            prices: [{ currency_code: "usd", amount: 3000 }],
                            inventory: [
                                {
                                    location_id: shippingPrerequisites2.stockLocation.id,
                                    quantity: 100,
                                },
                            ],
                        },
                    ],
                    extra: { shipping_profile_id: shippingPrerequisites2.shippingProfile.id },
                })
                await api.post(
                    `/vendor/sales-channels/${salesChannel.id}/products`,
                    { add: [product2.id] },
                    seller2Headers
                )
            })

            let prerequisiteCounter = 0

            const createShippingPrerequisites = async (headers: RequestHeaders, prefix: string) => {
                const uniqueSuffix = `_${prefix}_${Date.now()}_${++prerequisiteCounter}`

                // Create stock location
                const locationResponse = await api.post(
                    `/vendor/stock-locations`,
                    { name: `RetWarehouse${uniqueSuffix}` },
                    headers
                )
                const stockLocation = locationResponse.data.stock_location

                // Create fulfillment set
                await api.post(
                    `/vendor/stock-locations/${stockLocation.id}/fulfillment-sets`,
                    {
                        name: `Ret Fulfillment Set${uniqueSuffix}`,
                        type: "shipping",
                    },
                    headers
                )

                const updatedLocation = await api.get(
                    `/vendor/stock-locations/${stockLocation.id}?fields=*fulfillment_sets`,
                    headers
                )
                const fulfillmentSet = updatedLocation.data.stock_location.fulfillment_sets[0]

                // Create service zone
                const serviceZoneResponse = await api.post(
                    `/vendor/fulfillment-sets/${fulfillmentSet.id}/service-zones`,
                    {
                        name: `Ret Service Zone${uniqueSuffix}`,
                        geo_zones: [{ type: "country", country_code: "us" }],
                    },
                    headers
                )
                const serviceZone = serviceZoneResponse.data.fulfillment_set.service_zones.find(
                    (zone: { name: string }) => zone.name === `Ret Service Zone${uniqueSuffix}`
                )

                // Create shipping profile
                const shippingProfile = await createShippingProfile(appContainer, {
                    name: `Ret Shipping Profile${uniqueSuffix}`,
                }, { seller_id: headers.headers["x-seller-id"] })

                // Add fulfillment provider
                await api.post(
                    `/vendor/stock-locations/${stockLocation.id}/fulfillment-providers`,
                    { add: ["manual_manual"] },
                    headers
                )

                // Link stock location to sales channel
                await api.post(
                    `/vendor/stock-locations/${stockLocation.id}/sales-channels`,
                    { add: [salesChannel.id] },
                    headers
                )

                return {
                    stockLocation,
                    fulfillmentSet,
                    serviceZone,
                    shippingProfile,
                }
            }

            // Helper to create and complete a cart, returning the order with fulfilled items
            const createFulfilledOrder = async (
                sellerHeaders: RequestHeaders,
                variantId: string,
                stockLocation: StockLocationSeed
            ) => {
                // Create cart
                const cartResponse = await api.post(
                    `/store/carts`,
                    {
                        region_id: region.id,
                        sales_channel_id: salesChannel.id,
                        currency_code: "usd",
                    },
                    storeHeaders
                )
                let cart = cartResponse.data.cart

                // Add item via the seller's variant
                await api.post(
                    `/store/carts/${cart.id}/line-items`,
                    {
                        variant_id: variantId,
                        quantity: 2,
                    },
                    storeHeaders
                )

                // Get shipping options and add shipping method
                const shippingOptionsResponse = await api.get(
                    `/store/shipping-options?cart_id=${cart.id}`,
                    storeHeaders
                )

                const sellerShippingOptions = shippingOptionsResponse.data.shipping_options as Record<string, { id: string }[]>

                for (const [, options] of Object.entries(sellerShippingOptions)) {
                    if (options.length > 0) {
                        await api.post(
                            `/store/carts/${cart.id}/shipping-methods`,
                            { option_id: options[0].id },
                            storeHeaders
                        )
                    }
                }

                // Create payment collection
                const paymentCollectionResponse = await api.post(
                    `/store/payment-collections`,
                    { cart_id: cart.id },
                    storeHeaders
                )
                const paymentCollection = paymentCollectionResponse.data.payment_collection

                // Initialize payment session
                await api.post(
                    `/store/payment-collections/${paymentCollection.id}/payment-sessions`,
                    { provider_id: "pp_system_default" },
                    storeHeaders
                )

                // Complete cart
                const completeResponse = await api.post(
                    `/store/carts/${cart.id}/complete`,
                    {},
                    storeHeaders
                )

                const orderGroupId = completeResponse.data.order_group.id

                // Fetch order group with orders
                const orderGroupResponse = await api.get(
                    `/store/order-groups/${orderGroupId}?fields=*orders,orders.seller.id,*orders.items`,
                    storeHeaders
                )

                const order = orderGroupResponse.data.order_group.orders[0]

                // Get order with items for fulfillment
                const orderResponse = await api.get(
                    `/vendor/orders/${order.id}?fields=*items`,
                    sellerHeaders
                )
                const orderWithItems = orderResponse.data.order as OrderWithItems

                // Create fulfillment
                const fulfillmentResponse = await api.post(
                    `/vendor/orders/${order.id}/fulfillments`,
                    {
                        items: orderWithItems.items.map((item) => ({
                            id: item.id,
                            quantity: item.quantity,
                        })),
                        requires_shipping: true,
                        location_id: stockLocation.id,
                    },
                    sellerHeaders
                )

                const fulfillment = fulfillmentResponse.data.fulfillment

                // Create shipment
                await api.post(
                    `/vendor/orders/${order.id}/fulfillments/${fulfillment.id}/shipments`,
                    {
                        items: orderWithItems.items.map((item) => ({
                            id: item.id,
                            quantity: item.quantity,
                        })),
                    },
                    sellerHeaders
                )

                // Mark as delivered
                await api.post(
                    `/vendor/orders/${order.id}/fulfillments/${fulfillment.id}/mark-as-delivered`,
                    {},
                    sellerHeaders
                )

                // Get updated order with items
                const updatedOrderResponse = await api.get(
                    `/vendor/orders/${order.id}?fields=*items`,
                    sellerHeaders
                )

                return {
                    order: updatedOrderResponse.data.order as OrderWithItems,
                    stockLocation,
                    fulfillment,
                }
            }

            describe("POST /vendor/returns", () => {
                it("should create a return for an order", async () => {
                    const { order } = await createFulfilledOrder(seller1Headers, product1.variants[0].id, stockLocation1)

                    const response = await api.post(
                        `/vendor/returns`,
                        {
                            order_id: order.id,
                            description: "Customer wants to return items",
                        },
                        seller1Headers
                    )

                    expect(response.status).toEqual(200)
                    expect(response.data.return).toBeDefined()
                    expect(response.data.return.id).toBeDefined()
                    expect(response.data.order).toBeDefined()
                })

                it("should not allow creating return for another vendor's order", async () => {
                    const { order } = await createFulfilledOrder(seller1Headers, product1.variants[0].id, stockLocation1)

                    const response = await api
                        .post(
                            `/vendor/returns`,
                            {
                                order_id: order.id,
                                description: "Trying to create return on other vendor's order",
                            },
                            seller2Headers
                        )
                        .catch((e) => e.response)

                    expect(response.status).toEqual(404)
                })
            })

            describe("POST /store/returns", () => {
                const storeReturnBody = (orderId: string, itemId: string, quantity: number) => ({
                    order_id: orderId,
                    items: [{ id: itemId, quantity }],
                    return_shipping: { option_id: returnShippingOptionId },
                    location_id: stockLocation1.id,
                })

                it("lets the customer return their delivered order", async () => {
                    const { order } = await createFulfilledOrder(seller1Headers, product1.variants[0].id, stockLocation1)

                    const response = await api.post(
                        `/store/returns`,
                        storeReturnBody(order.id, order.items[0].id, 1),
                        storeHeaders
                    )

                    expect(response.status).toEqual(200)
                    expect(response.data.return.order_id).toEqual(order.id)
                    expect(response.data.return.items).toEqual([
                        expect.objectContaining({ item_id: order.items[0].id, quantity: 1 }),
                    ])
                })

                it("hides a registered customer's order from anonymous and foreign requests", async () => {
                    const { order } = await createFulfilledOrder(seller1Headers, product1.variants[0].id, stockLocation1)
                    const body = storeReturnBody(order.id, order.items[0].id, 1)

                    const anonymous = await api.post(`/store/returns`, body, publicHeaders).catch((e) => e.response)
                    expect(anonymous.status).toEqual(404)

                    const foreign = await api.post(`/store/returns`, body, otherCustomerHeaders).catch((e) => e.response)
                    expect(foreign.status).toEqual(404)

                    const vendorReturns = await api.get(`/vendor/returns?order_id=${order.id}`, seller1Headers)
                    expect(vendorReturns.data.returns).toHaveLength(0)
                })

                it("keeps guest orders returnable by order id", async () => {
                    const { order } = await createFulfilledOrder(seller1Headers, product1.variants[0].id, stockLocation1)
                    const customerModule = appContainer.resolve<ICustomerModuleService>(Modules.CUSTOMER)
                    await customerModule.updateCustomers(customerId, { has_account: false })

                    const response = await api.post(
                        `/store/returns`,
                        storeReturnBody(order.id, order.items[0].id, 1),
                        publicHeaders
                    )

                    expect(response.status).toEqual(200)
                })

                it("rejects another store's return shipping option, stock location and a requested reason", async () => {
                    const { order } = await createFulfilledOrder(seller1Headers, product1.variants[0].id, stockLocation1)
                    const body = storeReturnBody(order.id, order.items[0].id, 1)
                    const requestedReason = (
                        await api.post(
                            `/vendor/requests/return-reasons`,
                            { value: "store_requested_reason", label: "Store Requested Reason" },
                            seller2Headers
                        )
                    ).data.request

                    const attempts = [
                        { ...body, return_shipping: { option_id: seller2ReturnShippingOptionId } },
                        { ...body, location_id: stockLocation2.id },
                        {
                            ...body,
                            items: [{ id: order.items[0].id, quantity: 1, reason_id: requestedReason.id }],
                        },
                    ]
                    const responses = await Promise.all(
                        attempts.map((attempt) =>
                            api.post(`/store/returns`, attempt, storeHeaders).catch((e) => e.response)
                        )
                    )
                    expect(
                        attempts.map((attempt, index) => ({ body: attempt, status: responses[index].status }))
                    ).toEqual(attempts.map((attempt) => ({ body: attempt, status: 404 })))

                    const vendorReturns = await api.get(`/vendor/returns?order_id=${order.id}`, seller1Headers)
                    expect(vendorReturns.data.returns).toHaveLength(0)

                    const allowed = await api.post(`/store/returns`, body, storeHeaders)
                    expect(allowed.status).toEqual(200)
                })

                it("rejects returning more than is left to return", async () => {
                    const { order } = await createFulfilledOrder(seller1Headers, product1.variants[0].id, stockLocation1)
                    const itemId = order.items[0].id

                    const first = await api.post(`/store/returns`, storeReturnBody(order.id, itemId, 2), storeHeaders)
                    expect(first.status).toEqual(200)

                    const again = await api
                        .post(`/store/returns`, storeReturnBody(order.id, itemId, 1), storeHeaders)
                        .catch((e) => e.response)
                    expect(again.status).toEqual(400)
                })
            })

            describe("GET /vendor/returns", () => {
                it("should list returns for the vendor", async () => {
                    const { order } = await createFulfilledOrder(seller1Headers, product1.variants[0].id, stockLocation1)

                    // Create a return
                    await api.post(
                        `/vendor/returns`,
                        {
                            order_id: order.id,
                        },
                        seller1Headers
                    )

                    const response = await api.get(`/vendor/returns`, seller1Headers)

                    expect(response.status).toEqual(200)
                    expect(response.data.returns).toBeDefined()
                    expect(response.data.returns.length).toBeGreaterThanOrEqual(1)
                })

                it("should only return returns belonging to the vendor", async () => {
                    // Create fulfilled orders for both sellers
                    const { order: order1 } = await createFulfilledOrder(seller1Headers, product1.variants[0].id, stockLocation1)
                    const { order: order2 } = await createFulfilledOrder(seller2Headers, product2.variants[0].id, stockLocation2)

                    // Create returns for both sellers
                    await api.post(
                        `/vendor/returns`,
                        { order_id: order1.id },
                        seller1Headers
                    )

                    await api.post(
                        `/vendor/returns`,
                        { order_id: order2.id },
                        seller2Headers
                    )

                    // Get returns for seller 1
                    const seller1Response = await api.get(`/vendor/returns`, seller1Headers)
                    expect(seller1Response.status).toEqual(200)

                    // Get returns for seller 2
                    const seller2Response = await api.get(`/vendor/returns`, seller2Headers)
                    expect(seller2Response.status).toEqual(200)

                    // Verify no overlap in return IDs
                    const seller1ReturnIds = (
                        seller1Response.data.returns as { id: string }[]
                    ).map((r) => r.id)
                    const seller2ReturnIds = (
                        seller2Response.data.returns as { id: string }[]
                    ).map((r) => r.id)

                    const overlap = seller1ReturnIds.filter((id: string) => seller2ReturnIds.includes(id))
                    expect(overlap.length).toEqual(0)
                })
            })

            describe("GET /vendor/returns/:id", () => {
                it("should get a single return by id", async () => {
                    const { order } = await createFulfilledOrder(seller1Headers, product1.variants[0].id, stockLocation1)

                    // Create a return
                    const createResponse = await api.post(
                        `/vendor/returns`,
                        { order_id: order.id },
                        seller1Headers
                    )
                    const returnId = createResponse.data.return.id

                    const response = await api.get(`/vendor/returns/${returnId}`, seller1Headers)

                    expect(response.status).toEqual(200)
                    expect(response.data.return).toBeDefined()
                    expect(response.data.return.id).toEqual(returnId)
                })

                it("should not allow vendor to access another vendor's return", async () => {
                    const { order } = await createFulfilledOrder(seller1Headers, product1.variants[0].id, stockLocation1)

                    // Create a return as seller 1
                    const createResponse = await api.post(
                        `/vendor/returns`,
                        { order_id: order.id },
                        seller1Headers
                    )
                    const returnId = createResponse.data.return.id

                    // Seller 2 tries to access seller 1's return
                    const response = await api
                        .get(`/vendor/returns/${returnId}`, seller2Headers)
                        .catch((e) => e.response)

                    expect(response.status).toEqual(404)
                })
            })

            describe("POST /vendor/returns/:id", () => {
                it("should update a return", async () => {
                    const { order } = await createFulfilledOrder(seller1Headers, product1.variants[0].id, stockLocation1)

                    // Create a return
                    const createResponse = await api.post(
                        `/vendor/returns`,
                        { order_id: order.id },
                        seller1Headers
                    )
                    const returnId = createResponse.data.return.id

                    const response = await api.post(
                        `/vendor/returns/${returnId}`,
                        {
                            location_id: stockLocation1.id,
                        },
                        seller1Headers
                    )

                    expect(response.status).toEqual(200)
                    expect(response.data.return).toBeDefined()
                })

                it("should not allow updating another vendor's return", async () => {
                    const { order } = await createFulfilledOrder(seller1Headers, product1.variants[0].id, stockLocation1)

                    // Create a return as seller 1
                    const createResponse = await api.post(
                        `/vendor/returns`,
                        { order_id: order.id },
                        seller1Headers
                    )
                    const returnId = createResponse.data.return.id

                    // Seller 2 tries to update seller 1's return
                    const response = await api
                        .post(
                            `/vendor/returns/${returnId}`,
                            { location_id: stockLocation2.id },
                            seller2Headers
                        )
                        .catch((e) => e.response)

                    expect(response.status).toEqual(404)
                })
            })

            describe("POST /vendor/returns/:id/request-items", () => {
                it("should add items to return request", async () => {
                    const { order } = await createFulfilledOrder(seller1Headers, product1.variants[0].id, stockLocation1)

                    // Create a return
                    const createResponse = await api.post(
                        `/vendor/returns`,
                        { order_id: order.id },
                        seller1Headers
                    )
                    const returnId = createResponse.data.return.id

                    // Add items to return
                    const response = await api.post(
                        `/vendor/returns/${returnId}/request-items`,
                        {
                            items: order.items.map((item) => ({
                                id: item.id,
                                quantity: 1,
                            })),
                        },
                        seller1Headers
                    )

                    expect(response.status).toEqual(200)
                    expect(response.data.return).toBeDefined()
                    expect(response.data.order_preview).toBeDefined()
                })

                it("should not allow adding items to another vendor's return", async () => {
                    const { order } = await createFulfilledOrder(seller1Headers, product1.variants[0].id, stockLocation1)

                    // Create a return as seller 1
                    const createResponse = await api.post(
                        `/vendor/returns`,
                        { order_id: order.id },
                        seller1Headers
                    )
                    const returnId = createResponse.data.return.id

                    // Seller 2 tries to add items to seller 1's return
                    const response = await api
                        .post(
                            `/vendor/returns/${returnId}/request-items`,
                            {
                                items: order.items.map((item) => ({
                                    id: item.id,
                                    quantity: 1,
                                })),
                            },
                            seller2Headers
                        )
                        .catch((e) => e.response)

                    expect(response.status).toEqual(404)
                })
            })

            describe("POST /vendor/returns/:id/request", () => {
                it("should confirm return request", async () => {
                    const { order } = await createFulfilledOrder(seller1Headers, product1.variants[0].id, stockLocation1)

                    // Create a return
                    const createResponse = await api.post(
                        `/vendor/returns`,
                        { order_id: order.id },
                        seller1Headers
                    )
                    const returnId = createResponse.data.return.id

                    // Add items to return
                    await api.post(
                        `/vendor/returns/${returnId}/request-items`,
                        {
                            items: order.items.map((item) => ({
                                id: item.id,
                                quantity: 1,
                            })),
                        },
                        seller1Headers
                    )

                    // Confirm return request
                    const response = await api.post(
                        `/vendor/returns/${returnId}/request`,
                        {},
                        seller1Headers
                    )

                    expect(response.status).toEqual(200)
                    expect(response.data.return).toBeDefined()
                    expect(response.data.order_preview).toBeDefined()
                })

                it("should not allow confirming another vendor's return request", async () => {
                    const { order } = await createFulfilledOrder(seller1Headers, product1.variants[0].id, stockLocation1)

                    // Create a return as seller 1
                    const createResponse = await api.post(
                        `/vendor/returns`,
                        { order_id: order.id },
                        seller1Headers
                    )
                    const returnId = createResponse.data.return.id

                    // Add items to return
                    await api.post(
                        `/vendor/returns/${returnId}/request-items`,
                        {
                            items: order.items.map((item) => ({
                                id: item.id,
                                quantity: 1,
                            })),
                        },
                        seller1Headers
                    )

                    // Seller 2 tries to confirm seller 1's return request
                    const response = await api
                        .post(
                            `/vendor/returns/${returnId}/request`,
                            {},
                            seller2Headers
                        )
                        .catch((e) => e.response)

                    expect(response.status).toEqual(404)
                })
            })

            describe("DELETE /vendor/returns/:id/request", () => {
                it("should cancel return request", async () => {
                    const { order } = await createFulfilledOrder(seller1Headers, product1.variants[0].id, stockLocation1)

                    // Create a return
                    const createResponse = await api.post(
                        `/vendor/returns`,
                        { order_id: order.id },
                        seller1Headers
                    )
                    const returnId = createResponse.data.return.id

                    // Add items to return
                    await api.post(
                        `/vendor/returns/${returnId}/request-items`,
                        {
                            items: order.items.map((item) => ({
                                id: item.id,
                                quantity: 1,
                            })),
                        },
                        seller1Headers
                    )

                    // Cancel return request
                    const response = await api.delete(
                        `/vendor/returns/${returnId}/request`,
                        seller1Headers
                    )

                    expect(response.status).toEqual(200)
                    expect(response.data.id).toEqual(returnId)
                    expect(response.data.object).toEqual("return")
                    expect(response.data.deleted).toEqual(true)
                })

                it("should not allow canceling another vendor's return request", async () => {
                    const { order } = await createFulfilledOrder(seller1Headers, product1.variants[0].id, stockLocation1)

                    // Create a return as seller 1
                    const createResponse = await api.post(
                        `/vendor/returns`,
                        { order_id: order.id },
                        seller1Headers
                    )
                    const returnId = createResponse.data.return.id

                    // Seller 2 tries to cancel seller 1's return request
                    const response = await api
                        .delete(`/vendor/returns/${returnId}/request`, seller2Headers)
                        .catch((e) => e.response)

                    expect(response.status).toEqual(404)
                })
            })

            describe("POST /vendor/returns/:id/receive", () => {
                it("should begin receiving a return", async () => {
                    const { order } = await createFulfilledOrder(seller1Headers, product1.variants[0].id, stockLocation1)

                    // Create a return
                    const createResponse = await api.post(
                        `/vendor/returns`,
                        { order_id: order.id },
                        seller1Headers
                    )
                    const returnId = createResponse.data.return.id

                    // Add items to return
                    await api.post(
                        `/vendor/returns/${returnId}/request-items`,
                        {
                            items: order.items.map((item) => ({
                                id: item.id,
                                quantity: 1,
                            })),
                        },
                        seller1Headers
                    )

                    // Confirm return request
                    await api.post(
                        `/vendor/returns/${returnId}/request`,
                        {},
                        seller1Headers
                    )

                    // Begin receiving the return
                    const response = await api.post(
                        `/vendor/returns/${returnId}/receive`,
                        {
                            description: "Beginning to receive return",
                        },
                        seller1Headers
                    )

                    expect(response.status).toEqual(200)
                    expect(response.data.return).toBeDefined()
                    expect(response.data.order).toBeDefined()
                })

                it("should not allow receiving another vendor's return", async () => {
                    const { order } = await createFulfilledOrder(seller1Headers, product1.variants[0].id, stockLocation1)

                    // Create a return as seller 1
                    const createResponse = await api.post(
                        `/vendor/returns`,
                        { order_id: order.id },
                        seller1Headers
                    )
                    const returnId = createResponse.data.return.id

                    // Add items and confirm
                    await api.post(
                        `/vendor/returns/${returnId}/request-items`,
                        {
                            items: order.items.map((item) => ({
                                id: item.id,
                                quantity: 1,
                            })),
                        },
                        seller1Headers
                    )

                    await api.post(
                        `/vendor/returns/${returnId}/request`,
                        {},
                        seller1Headers
                    )

                    // Seller 2 tries to receive seller 1's return
                    const response = await api
                        .post(
                            `/vendor/returns/${returnId}/receive`,
                            {},
                            seller2Headers
                        )
                        .catch((e) => e.response)

                    expect(response.status).toEqual(404)
                })
            })

            describe("POST /vendor/returns/:id/cancel", () => {
                it("should cancel a return", async () => {
                    const { order } = await createFulfilledOrder(seller1Headers, product1.variants[0].id, stockLocation1)

                    // Create a return
                    const createResponse = await api.post(
                        `/vendor/returns`,
                        { order_id: order.id },
                        seller1Headers
                    )
                    const returnId = createResponse.data.return.id

                    // Add items to return
                    await api.post(
                        `/vendor/returns/${returnId}/request-items`,
                        {
                            items: order.items.map((item) => ({
                                id: item.id,
                                quantity: 1,
                            })),
                        },
                        seller1Headers
                    )

                    // Confirm return request
                    await api.post(
                        `/vendor/returns/${returnId}/request`,
                        {},
                        seller1Headers
                    )

                    // Cancel the return
                    const response = await api.post(
                        `/vendor/returns/${returnId}/cancel`,
                        {},
                        seller1Headers
                    )

                    expect(response.status).toEqual(200)
                })

                it("should not allow canceling another vendor's return", async () => {
                    const { order } = await createFulfilledOrder(seller1Headers, product1.variants[0].id, stockLocation1)

                    // Create a return as seller 1
                    const createResponse = await api.post(
                        `/vendor/returns`,
                        { order_id: order.id },
                        seller1Headers
                    )
                    const returnId = createResponse.data.return.id

                    // Add items and confirm
                    await api.post(
                        `/vendor/returns/${returnId}/request-items`,
                        {
                            items: order.items.map((item) => ({
                                id: item.id,
                                quantity: 1,
                            })),
                        },
                        seller1Headers
                    )

                    await api.post(
                        `/vendor/returns/${returnId}/request`,
                        {},
                        seller1Headers
                    )

                    // Seller 2 tries to cancel seller 1's return
                    const response = await api
                        .post(
                            `/vendor/returns/${returnId}/cancel`,
                            {},
                            seller2Headers
                        )
                        .catch((e) => e.response)

                    expect(response.status).toEqual(404)
                })
            })
        })
    },
})
