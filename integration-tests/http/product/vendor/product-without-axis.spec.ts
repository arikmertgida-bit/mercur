import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { MercurModules } from "@mercurjs/types"
import {
  IProductModuleService,
  ISalesChannelModuleService,
  MedusaContainer,
} from "@medusajs/framework/types"

import {
  adminHeaders,
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../helpers/create-admin-user"
import removePlaceholderProductOptions from "@acme/api/src/migration-scripts/remove-placeholder-product-options"
import { createSellerUser } from "../../../helpers/create-seller-user"
import { createShippingProfile } from "../../../helpers/create-shipping-profile"

jest.setTimeout(120000)

type Headers = { headers: Record<string, string> }

type ProductRow = {
  options: { title: string; values: { value: string }[] }[]
  attributes: { id: string; name: string }[]
  variants: {
    id: string
    title: string
    options: { value: string; option?: { title: string } | null }[]
  }[]
}

const LEGACY_TITLE = "Varsayılan seçenek"
const LEGACY_VALUE = "Varsayılan seçenek değeri"
const STORE_FIELDS =
  "*variants,*variants.options,variants.options.option.title,*options,*options.values"

/**
 * A product sold in a single version has no option at all: customers used to
 * see "Varsayılan seçenek: Varsayılan seçenek değeri" (in the language of the
 * seller's panel) or "__default__" on it.
 */
medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Product without a variant axis", () => {
      let container: MedusaContainer
      let headers: Headers
      let storeHeaders: ReturnType<typeof generateStoreHeaders>
      let salesChannelId: string
      let sellerId: string
      let profileId: string
      let counter = 0

      beforeAll(() => {
        container = getContainer()
      })

      beforeEach(async () => {
        counter += 1
        await createAdminUser(dbConnection, adminHeaders, container)
        const salesChannel = await container
          .resolve<ISalesChannelModuleService>(Modules.SALES_CHANNEL)
          .createSalesChannels({ name: "Axis Channel" })
        salesChannelId = salesChannel.id
        const publishableKey = await generatePublishableKey(container)
        storeHeaders = generateStoreHeaders({ publishableKey })
        await container.resolve(ContainerRegistrationKeys.LINK).create({
          [Modules.API_KEY]: { publishable_key_id: publishableKey.id },
          [Modules.SALES_CHANNEL]: { sales_channel_id: salesChannelId },
        })

        const seller = await createSellerUser(container, {
          email: `without-axis${counter}@kayi.test`,
          name: `Without Axis ${counter}`,
          autoApprove: true,
        })
        headers = seller.headers
        sellerId = seller.seller.id
        profileId = (
          await createShippingProfile(
            container,
            { name: `Eksensiz profili ${counter}` },
            { seller_id: sellerId }
          )
        ).id
      })

      const sell = async (id: string) => {
        await container.resolve(ContainerRegistrationKeys.LINK).create({
          [Modules.PRODUCT]: { product_id: id },
          [Modules.SALES_CHANNEL]: { sales_channel_id: salesChannelId },
        })
      }

      const createProduct = async (body: object): Promise<string> => {
        const res = await api.post(
          `/vendor/products`,
          {
            title: `Eksensiz ${counter}`,
            status: "published",
            shipping_profile_id: profileId,
            ...body,
          },
          headers
        )
        const id: string = res.data.product.id
        await sell(id)
        return id
      }

      const storeProduct = async (id: string): Promise<ProductRow> =>
        (await api.get(`/store/products/${id}?fields=${STORE_FIELDS}`, storeHeaders))
          .data.product
      const vendorProduct = async (id: string): Promise<ProductRow> =>
        (await api.get(`/vendor/products/${id}`, headers)).data.product
      const adminProduct = async (id: string): Promise<ProductRow> =>
        (await api.get(`/admin/products/${id}`, adminHeaders)).data.product

      const optionTitles = (product: ProductRow): string[] =>
        (product.options ?? []).map((option) => option.title)
      const variantOptions = (product: ProductRow): [string, string][] =>
        product.variants.map((variant): [string, string] => [
          variant.title,
          (variant.options ?? [])
            .map((value) => `${value.option?.title}=${value.value}`)
            .join(),
        ])

      const expectNoOptions = async (id: string) => {
        const store = await storeProduct(id)
        expect(optionTitles(store)).toEqual([])
        expect(store.variants).toHaveLength(1)
        expect(store.variants[0].options ?? []).toEqual([])
        for (const product of [await vendorProduct(id), await adminProduct(id)]) {
          expect(optionTitles(product)).toEqual([])
          expect(product.attributes ?? []).toEqual([])
          expect(product.variants).toHaveLength(1)
        }
      }

      it("gives a seller's single-version product no option", async () => {
        await expectNoOptions(await createProduct({ variants: [{ title: "Tek" }] }))
      })

      it("gives an admin's single-version product no option", async () => {
        const res = await api.post(
          `/admin/products`,
          {
            title: `Admin eksensiz ${counter}`,
            status: "published",
            seller_ids: [sellerId],
            shipping_profile_id: profileId,
            variants: [{ title: "Tek" }],
          },
          adminHeaders
        )
        const id: string = res.data.product.id
        await sell(id)
        await expectNoOptions(id)
      })

      it("gives a single-version product from a CSV no option", async () => {
        const handle = `csv-eksensiz-${counter}`
        const form = new FormData()
        form.append(
          "file",
          new Blob(
            [
              [
                "Product Handle,Product Title,Product Status,Shipping Profile Id,Variant Title,Variant Price USD",
                `${handle},CSV Eksensiz,published,${profileId},Tek,10`,
              ].join("\n"),
            ],
            { type: "text/csv" }
          ),
          "urunler.csv"
        )
        await api.post(`/vendor/products/import`, form, headers)
        const {
          data: [product],
        } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "product",
          fields: ["id"],
          filters: { handle },
        })
        await sell(product.id)
        await expectNoOptions(product.id)
      })

      it("takes an axis and variants later, without a leftover option", async () => {
        const id = await createProduct({ variants: [{ title: "Tek" }] })
        await api.post(
          `/vendor/products/${id}/attributes/batch`,
          {
            add: [
              {
                title: "Renk",
                type: "multi_select",
                values: ["Siyah", "Beyaz"],
                is_variant_axis: true,
              },
            ],
          },
          headers
        )
        const [variant] = (await storeProduct(id)).variants
        await api.post(
          `/vendor/products/${id}/variants/${variant.id}`,
          { options: { Renk: "Siyah" } },
          headers
        )
        await api.post(
          `/vendor/products/${id}/variants`,
          { title: "Beyaz", options: { Renk: "Beyaz" } },
          headers
        )

        const store = await storeProduct(id)
        expect(optionTitles(store)).toEqual(["Renk"])
        expect(variantOptions(store)).toEqual([
          ["Tek", "Renk=Siyah"],
          ["Beyaz", "Renk=Beyaz"],
        ])
      })

      it("refuses a second variant customers could not choose", async () => {
        const id = await createProduct({ variants: [{ title: "Tek" }] })
        const vendor = await api
          .post(
            `/vendor/products/${id}/variants`,
            { title: "Ikinci" },
            { headers: { ...headers.headers, "accept-language": "tr" } }
          )
          .catch((e) => e.response)
        expect(vendor.status).toEqual(400)
        expect(vendor.data.code).toEqual("product_variant_options_required")

        const admin = await api
          .post(`/admin/products/${id}/variants`, { title: "Ikinci" }, adminHeaders)
          .catch((e) => e.response)
        expect(admin.status).toEqual(400)

        const batch = await api
          .post(
            `/admin/products/${id}/variants/batch`,
            { create: [{ title: "Ikinci" }] },
            adminHeaders
          )
          .catch((e) => e.response)
        expect(batch.status).toEqual(400)

        const created = await api
          .post(
            `/vendor/products`,
            {
              title: "Iki eksensiz",
              shipping_profile_id: profileId,
              variants: [{ title: "Bir" }, { title: "Iki" }],
            },
            headers
          )
          .catch((e) => e.response)
        expect(created.status).toEqual(400)

        expect((await storeProduct(id)).variants).toHaveLength(1)
      })

      it("takes a new variant once the only one is removed", async () => {
        const id = await createProduct({ variants: [{ title: "Tek" }] })
        const [variant] = (await storeProduct(id)).variants
        await api.delete(`/vendor/products/${id}/variants/${variant.id}`, headers)
        await api.post(`/vendor/products/${id}/variants`, { title: "Yeni" }, headers)
        expect((await storeProduct(id)).variants.map((v) => v.title)).toEqual([
          "Yeni",
        ])
      })

      it("cleans the placeholder options stored before, once, and nothing else", async () => {
        const legacy = await createProduct({
          attributes: [
            {
              title: LEGACY_TITLE,
              type: "multi_select",
              values: [LEGACY_VALUE],
              is_variant_axis: true,
            },
          ],
          variants: [{ title: "Tek", options: { [LEGACY_TITLE]: LEGACY_VALUE } }],
        })
        const own = await createProduct({
          title: `Tek renk ${counter}`,
          attributes: [
            {
              title: "Renk",
              type: "multi_select",
              values: ["Siyah"],
              is_variant_axis: true,
            },
          ],
          variants: [{ title: "Siyah", options: { Renk: "Siyah" } }],
        })
        const productService = container.resolve<IProductModuleService>(
          Modules.PRODUCT
        )
        const placeholder = await productService.createProducts({
          title: "Yer tutucu",
          options: [{ title: "__default__", values: ["__default__"] }],
          variants: [{ title: "Tek", options: { __default__: "__default__" } }],
        })
        await sell(placeholder.id)
        const variantIds = (await storeProduct(legacy)).variants.map((v) => v.id)

        const args = { container, args: [] }
        await removePlaceholderProductOptions(args)
        await removePlaceholderProductOptions(args)

        await expectNoOptions(legacy)
        expect((await storeProduct(legacy)).variants.map((v) => v.id)).toEqual(
          variantIds
        )
        const cleaned = await productService.retrieveProduct(placeholder.id, {
          relations: ["options", "variants", "variants.options"],
        })
        expect(cleaned.options).toEqual([])
        expect(cleaned.variants[0].options).toEqual([])
        expect(variantOptions(await storeProduct(own))).toEqual([
          ["Siyah", "Renk=Siyah"],
        ])
        const attributes = await container
          .resolve(MercurModules.PRODUCT_ATTRIBUTE)
          .listProductAttributes({ name: LEGACY_TITLE })
        expect(attributes).toEqual([])
      })
    })
  },
})
