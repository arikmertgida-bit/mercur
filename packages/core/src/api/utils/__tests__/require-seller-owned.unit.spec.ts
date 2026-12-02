const ensureSellerOwnsVariants = jest.fn()
const validatePriceListPrices = jest.fn()
const validateSellerStockLocations = jest.fn()

jest.mock("../../vendor/products/helpers", () => ({
  ensureSellerOwnsProduct: jest.fn(),
  ensureSellerOwnsVariants: (...args: unknown[]) => ensureSellerOwnsVariants(...args),
}))
jest.mock("../../vendor/price-lists/helpers", () => ({
  validateSellerPriceList: jest.fn(),
  validatePriceListPrices: (...args: unknown[]) => validatePriceListPrices(...args),
}))
jest.mock("../../vendor/stock-locations/helpers", () => ({
  validateSellerStockLocations: (...args: unknown[]) =>
    validateSellerStockLocations(...args),
}))
jest.mock("../../vendor/shipping-options/helpers", () => ({
  validateSellerShippingOption: jest.fn(),
}))
jest.mock("../../vendor/fulfillment-sets/helpers", () => ({
  validateSellerFulfillmentSet: jest.fn(),
  validateFulfillmentSetServiceZone: jest.fn(),
}))

import { MedusaError } from "@medusajs/framework/utils"

import {
  readOwnershipIds,
  requireSellerOwned,
  SELLER_OWNED,
} from "../require-seller-owned"

const scope = { resolve: jest.fn() }

const run = async (
  middleware: ReturnType<typeof requireSellerOwned>,
  request: { params?: Record<string, string>; validatedBody?: object }
): Promise<unknown> => {
  const next = jest.fn()
  await middleware(
    {
      params: request.params ?? {},
      validatedBody: request.validatedBody,
      scope,
      seller_context: { seller_id: "sel_1" },
    } as never,
    {} as never,
    next
  )
  expect(next).toHaveBeenCalledTimes(1)
  return next.mock.calls[0][0]
}

describe("requireSellerOwned", () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it("reads ids from params and from nested arrays of the body", () => {
    const request = {
      params: { id: "plist_1" },
      body: {
        create: [{ variant_id: "v1" }, { variant_id: "v2" }, { amount: 3 }],
        update: [{ id: "p1", variant_id: "v1" }],
        delete: ["p2", "", 7],
        location_id: "sloc_1",
      },
    }

    expect(readOwnershipIds(request, ["params.id"])).toEqual(["plist_1"])
    expect(
      readOwnershipIds(request, ["body.create[].variant_id", "body.update[].variant_id"])
    ).toEqual(["v1", "v2"])
    expect(readOwnershipIds(request, ["body.update[].id", "body.delete[]"])).toEqual([
      "p1",
      "p2",
    ])
    expect(readOwnershipIds(request, ["body.location_id"])).toEqual(["sloc_1"])
    expect(readOwnershipIds(request, ["body.missing[].id", "params.zone_id"])).toEqual([])
    expect(readOwnershipIds({ params: {}, body: undefined }, ["body.location_id"])).toEqual([])
  })

  it("checks the ids with the entity's helper for the caller's seller", async () => {
    const middleware = requireSellerOwned({
      entity: "product_variant",
      from: ["body.create[].variant_id"],
    })

    const error = await run(middleware, {
      validatedBody: { create: [{ variant_id: "v1" }, { variant_id: "v1" }] },
    })

    expect(error).toBeUndefined()
    expect(ensureSellerOwnsVariants).toHaveBeenCalledWith(scope, "sel_1", ["v1"])
  })

  it("passes a helper's 404 on to the error handler", async () => {
    const notFound = new MedusaError(MedusaError.Types.NOT_FOUND, "Variant was not found")
    ensureSellerOwnsVariants.mockRejectedValueOnce(notFound)
    const middleware = requireSellerOwned({
      entity: "product_variant",
      from: "body.prices[].variant_id",
    })

    const error = await run(middleware, {
      validatedBody: { prices: [{ variant_id: "foreign" }] },
    })

    expect(error).toBe(notFound)
  })

  it("does nothing when the request carries no id at that source", async () => {
    const middleware = requireSellerOwned({
      entity: "stock_location",
      from: "body.location_id",
    })

    expect(await run(middleware, { validatedBody: { note: "x" } })).toBeUndefined()
    expect(validateSellerStockLocations).not.toHaveBeenCalled()
  })

  it("scopes child records to the parent named by `within`", async () => {
    const middleware = requireSellerOwned({
      entity: "price_list_price",
      from: ["body.update[].id", "body.delete[]"],
      within: "params.id",
    })

    await run(middleware, {
      params: { id: "plist_1" },
      validatedBody: { update: [{ id: "price_1" }], delete: ["price_2"] },
    })

    expect(validatePriceListPrices).toHaveBeenCalledWith(scope, "plist_1", [
      "price_1",
      "price_2",
    ])
  })

  it("answers 404 when a scoped entity has no parent id", async () => {
    const middleware = requireSellerOwned({
      entity: "price_list_price",
      from: "body.delete[]",
      within: "params.id",
    })

    const error = await run(middleware, { validatedBody: { delete: ["price_1"] } })

    expect(MedusaError.isMedusaError(error)).toBe(true)
    expect((error as MedusaError).type).toEqual(MedusaError.Types.NOT_FOUND)
    expect(validatePriceListPrices).not.toHaveBeenCalled()
  })

  it("exposes what it requires for the route scan", () => {
    const middleware = requireSellerOwned({
      entity: "shipping_option",
      from: "body.shipping_option_id",
    })

    expect(middleware[SELLER_OWNED]).toEqual({
      entity: "shipping_option",
      from: ["body.shipping_option_id"],
      within: undefined,
    })
  })
})
