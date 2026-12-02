import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  IProductModuleService,
  ISalesChannelModuleService,
  MedusaContainer,
} from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { syncTestCustomFields } from "../../../helpers/custom-fields"
import { seedSellerProductWithShipping } from "../../../helpers/split-order-checkout"

jest.setTimeout(180000)

type Headers = { headers: Record<string, string> }
type Seed = Awaited<ReturnType<typeof seedSellerProductWithShipping>>
type AttributeRow = {
  id: string
  name: string
  product_id: string | null
  values: { id: string; name: string }[]
}

/**
 * Product edits name nested records by id: images, variants, variant prices
 * and attributes. The Own store names another store's record in each; every
 * request answers 404 and the other store's product stays as it was.
 */
medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api }) => {
    describe("Vendor - another product's ids in product edits", () => {
      let container: MedusaContainer
      let own: Seed
      let foreign: Seed

      const expect404 = async (path: string, body: object, headers: Headers) => {
        const response = await api.post(path, body, headers).catch((e) => e.response)
        expect({ path, body, status: response.status }).toEqual({ path, body, status: 404 })
      }

      const imagesOf = async (productId: string): Promise<{ id: string; url: string }[]> => {
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data } = await query.graph({
          entity: "product",
          fields: ["images.id", "images.url"],
          filters: { id: productId },
        })
        return data[0]?.images ?? []
      }

      const inlineAttributesOf = async (productId: string): Promise<AttributeRow[]> => {
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data } = await query.graph({
          entity: "product_attribute",
          fields: ["id", "name", "product_id", "values.id", "values.name"],
          filters: { product_id: productId },
        })
        return data as AttributeRow[]
      }

      const addImage = async (productId: string, url: string): Promise<string> => {
        const products = container.resolve<IProductModuleService>(Modules.PRODUCT)
        await products.updateProducts(productId, { images: [{ url }] })
        const [image] = await imagesOf(productId)
        return image.id
      }

      // The image URL check needs the storage base; the images here are
      // product data URLs, not uploads, so any other base serves.
      const previousFileUrl = process.env.MINIO_FILE_URL

      beforeAll(async () => {
        container = getContainer()
        await syncTestCustomFields(container)
        process.env.MINIO_FILE_URL = "https://uploads.test/kayi-media"
      })

      afterAll(() => {
        process.env.MINIO_FILE_URL = previousFileUrl
      })

      beforeEach(async () => {
        const salesChannelId = (
          await container
            .resolve<ISalesChannelModuleService>(Modules.SALES_CHANNEL)
            .createSalesChannels({ name: "Product Ids Channel" })
        ).id
        const seed = { container, api, salesChannelId, stocked: 10, price: 100 }
        own = await seedSellerProductWithShipping({ ...seed, email: "own@test.com", name: "Own" })
        foreign = await seedSellerProductWithShipping({
          ...seed,
          email: "foreign@test.com",
          name: "Foreign",
        })
      })

      it("cannot move or link another product's image", async () => {
        const ownUrl = "https://images.test/own.png"
        const ownImageId = await addImage(own.product.id, ownUrl)
        const foreignImageId = await addImage(foreign.product.id, "https://images.test/foreign.png")

        await expect404(
          `/vendor/products/${own.product.id}/variants/${own.variantId}`,
          { images: { add: [foreignImageId] } },
          own.headers
        )
        await expect404(
          `/vendor/products/${own.product.id}`,
          { images: [{ id: foreignImageId, url: ownUrl }] },
          own.headers
        )
        await expect404(
          `/vendor/products/${own.product.id}/variants/${own.variantId}`,
          { images: { remove: [foreignImageId] } },
          own.headers
        )

        expect(await imagesOf(foreign.product.id)).toEqual([
          { id: foreignImageId, url: "https://images.test/foreign.png" },
        ])
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data } = await query.graph({
          entity: "product_variant",
          fields: ["images.id"],
          filters: { id: own.variantId },
        })
        expect(data[0].images.map((image: { id: string }) => image.id)).not.toContain(
          foreignImageId
        )

        const allowed = await api.post(
          `/vendor/products/${own.product.id}`,
          { images: [{ id: ownImageId, url: ownUrl }] },
          own.headers
        )
        expect(allowed.status).toEqual(202)
      })

      it("cannot name another product's variant or another variant's price", async () => {
        await expect404(
          `/vendor/products/${own.product.id}`,
          { variants: [{ id: foreign.variantId, title: "Taken" }] },
          own.headers
        )

        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const pricesOf = async (variantId: string) => {
          const { data } = await query.graph({
            entity: "product_variant",
            fields: ["price_set.prices.id", "price_set.prices.amount"],
            filters: { id: variantId },
          })
          return data[0].price_set.prices as { id: string; amount: number }[]
        }
        const [foreignPrice] = await pricesOf(foreign.variantId)

        await expect404(
          `/vendor/products/${own.product.id}/variants/${own.variantId}`,
          { prices: [{ id: foreignPrice.id, amount: 1, currency_code: "usd" }] },
          own.headers
        )
        expect(await pricesOf(foreign.variantId)).toEqual([foreignPrice])

        const [ownPrice] = await pricesOf(own.variantId)
        const allowed = await api.post(
          `/vendor/products/${own.product.id}/variants/${own.variantId}`,
          { prices: [{ id: ownPrice.id, amount: 150, currency_code: "usd" }] },
          own.headers
        )
        expect(allowed.status).toEqual(202)
      })

      it("cannot use, rename or delete another product's inline attribute", async () => {
        const inline = (title: string) => ({
          add: [{ title, type: "single_select", values: ["Small", "Large"] }],
        })
        await api.post(
          `/vendor/products/${foreign.product.id}/attributes/batch`,
          inline("Foreign Size"),
          foreign.headers
        )
        await api.post(
          `/vendor/products/${own.product.id}/attributes/batch`,
          inline("Own Size"),
          own.headers
        )
        const [foreignAttribute] = await inlineAttributesOf(foreign.product.id)
        const [ownAttribute] = await inlineAttributesOf(own.product.id)
        const foreignValueId = foreignAttribute.values[0].id
        const batch = `/vendor/products/${own.product.id}/attributes/batch`

        await expect404(batch, { remove: [foreignAttribute.id] }, own.headers)
        await expect404(batch, { update: [{ id: foreignAttribute.id, title: "Taken" }] }, own.headers)
        await expect404(
          batch,
          { add: [{ id: foreignAttribute.id, value_ids: [foreignValueId] }] },
          own.headers
        )
        await expect404(
          batch,
          { update: [{ id: ownAttribute.id, add: [foreignValueId] }] },
          own.headers
        )
        await expect404(
          `/vendor/products`,
          {
            title: "New Product",
            shipping_profile_id: own.shippingProfileId,
            attributes: [{ id: foreignAttribute.id, value_ids: [foreignValueId] }],
          },
          own.headers
        )

        const read = await api
          .get(`/vendor/product-attributes/${foreignAttribute.id}`, own.headers)
          .catch((e) => e.response)
        expect(read.status).toEqual(404)
        const ownRead = await api.get(`/vendor/product-attributes/${ownAttribute.id}`, own.headers)
        expect(ownRead.status).toEqual(200)

        const [kept] = await inlineAttributesOf(foreign.product.id)
        expect({ id: kept.id, name: kept.name, values: kept.values.length }).toEqual({
          id: foreignAttribute.id,
          name: "Foreign Size",
          values: 2,
        })

        const allowed = await api.post(
          batch,
          { update: [{ id: ownAttribute.id, title: "Own Size Renamed" }] },
          own.headers
        )
        expect(allowed.status).toEqual(202)
      })
    })
  },
})
