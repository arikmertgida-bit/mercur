import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { MercurModules } from "@mercurjs/types"
import {
  IProductModuleService,
  ISalesChannelModuleService,
  MedusaContainer,
  UpdateProductOptionValueDTO,
} from "@medusajs/framework/types"

import {
  adminHeaders,
  createAdminUser,
  generatePublishableKey,
  generateStoreHeaders,
} from "../../../helpers/create-admin-user"
import backfillOptionValueRanks from "@acme/api/src/migration-scripts/backfill-option-value-ranks"
import { createSellerUser } from "../../../helpers/create-seller-user"
import { createShippingProfile } from "../../../helpers/create-shipping-profile"

jest.setTimeout(120000)

type Headers = { headers: Record<string, string> }

type OptionRow = { title: string; values: { value: string; rank: number | null }[] }
type AttributeRow = {
  id: string
  name: string
  values: { id: string; name: string; rank: number }[]
}
type VariantRow = { title: string; variant_rank: number }
type ProductRow = {
  options: OptionRow[]
  attributes: AttributeRow[]
  variants: VariantRow[]
}

// Deliberately not alphabetical and long enough that a random order (Medusa
// creates every value in the same millisecond) cannot match it by luck.
const SIZES = ["S", "M", "L", "XL", "XXL", "3XL", "XS", "Tek"]
const COLORS = ["Siyah", "Beyaz", "Kirmizi", "Antrasit", "Mor", "Bej", "Ekru"]
const NUMBERS = ["36", "37", "38", "39", "40", "41", "42", "43"]

/**
 * The order a seller or admin types option values in is the order every
 * reader gets them in: storefront product page, seller panel, admin panel.
 */
medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Product option value order", () => {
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
          .createSalesChannels({ name: "Order Channel" })
        salesChannelId = salesChannel.id
        const publishableKey = await generatePublishableKey(container)
        storeHeaders = generateStoreHeaders({ publishableKey })
        await container.resolve(ContainerRegistrationKeys.LINK).create({
          [Modules.API_KEY]: { publishable_key_id: publishableKey.id },
          [Modules.SALES_CHANNEL]: { sales_channel_id: salesChannelId },
        })

        const seller = await createSellerUser(container, {
          email: `option-order${counter}@kayi.test`,
          name: `Option Order ${counter}`,
          autoApprove: true,
        })
        headers = seller.headers
        sellerId = seller.seller.id
        profileId = (
          await createShippingProfile(
            container,
            { name: `Sira profili ${counter}` },
            { seller_id: sellerId }
          )
        ).id
      })

      const variantsFor = (option: string, values: string[]) =>
        values.map((value) => ({ title: value, options: { [option]: value } }))

      const sell = async (id: string) => {
        await container.resolve(ContainerRegistrationKeys.LINK).create({
          [Modules.PRODUCT]: { product_id: id },
          [Modules.SALES_CHANNEL]: { sales_channel_id: salesChannelId },
        })
      }

      const createProduct = async (
        attributes: object[],
        variants: object[]
      ): Promise<string> => {
        const res = await api.post(
          `/vendor/products`,
          {
            title: `Sira ${counter}`,
            status: "published",
            shipping_profile_id: profileId,
            attributes,
            variants,
          },
          headers
        )
        const id: string = res.data.product.id
        await sell(id)
        return id
      }

      const storeProduct = async (id: string): Promise<ProductRow> =>
        (await api.get(`/store/products/${id}`, storeHeaders)).data.product
      const vendorProduct = async (id: string): Promise<ProductRow> =>
        (await api.get(`/vendor/products/${id}`, headers)).data.product
      const adminProduct = async (id: string): Promise<ProductRow> =>
        (await api.get(`/admin/products/${id}`, adminHeaders)).data.product

      const optionValues = (product: ProductRow, title: string): string[] =>
        (
          product.options.find((option) => option.title === title)?.values ?? []
        ).map((value) => value.value)
      const attributeValues = (product: ProductRow, name: string): string[] =>
        (
          product.attributes.find((attribute) => attribute.name === name)
            ?.values ?? []
        ).map((value) => value.name)

      const expectOrder = async (id: string, name: string, expected: string[]) => {
        expect({
          store: optionValues(await storeProduct(id), name),
          vendor: attributeValues(await vendorProduct(id), name),
          admin: attributeValues(await adminProduct(id), name),
        }).toEqual({ store: expected, vendor: expected, admin: expected })
      }

      const createGlobalAxis = async (
        name: string,
        values: { name: string; rank?: number }[]
      ): Promise<AttributeRow> =>
        (
          await api.post(
            `/admin/product-attributes`,
            { name, type: "multi_select", is_variant_axis: true, values },
            adminHeaders
          )
        ).data.product_attribute

      const globalAxis = async (id: string): Promise<AttributeRow> =>
        (await api.get(`/admin/product-attributes/${id}`, adminHeaders)).data
          .product_attribute

      const idsByName = (attribute: AttributeRow) =>
        new Map(attribute.values.map((value) => [value.name, value.id]))

      const attributeId = async (id: string, name: string): Promise<string> => {
        const found = (await vendorProduct(id)).attributes.find(
          (attribute) => attribute.name === name
        )
        if (!found) {
          throw new Error(`attribute ${name} not found`)
        }
        return found.id
      }

      const updateAttribute = (id: string, update: object) =>
        api.post(
          `/vendor/products/${id}/attributes/batch`,
          { update: [update] },
          headers
        )

      it("keeps the seller's order for a product-scoped axis", async () => {
        const id = await createProduct(
          [{ title: "Beden", type: "multi_select", values: SIZES, is_variant_axis: true }],
          variantsFor("Beden", SIZES)
        )
        await expectOrder(id, "Beden", SIZES)
        expect((await storeProduct(id)).variants.map((v) => v.title)).toEqual(SIZES)
        expect((await vendorProduct(id)).variants.map((v) => v.title)).toEqual(SIZES)
      })

      it("keeps the seller's order of the axes themselves", async () => {
        const axes = ["Renk", "Beden", "Boy", "Kumas", "Astar", "Desen"]
        const id = await createProduct(
          axes.map((title) => ({
            title,
            type: "multi_select",
            values: ["b", "a"],
            is_variant_axis: true,
          })),
          [{ title: "b", options: Object.fromEntries(axes.map((axis) => [axis, "b"])) }]
        )
        expect((await storeProduct(id)).options.map((o) => o.title)).toEqual(axes)
        expect((await vendorProduct(id)).attributes.map((a) => a.name)).toEqual(axes)
      })

      it("appends values added later and follows a new order", async () => {
        const id = await createProduct(
          [{ title: "Beden", type: "multi_select", values: SIZES, is_variant_axis: true }],
          variantsFor("Beden", SIZES)
        )
        const added = ["9XL", "8XL", "7XL", "6XL"]
        await updateAttribute(id, {
          id: await attributeId(id, "Beden"),
          add: added.map((value) => ({ value })),
        })
        await expectOrder(id, "Beden", [...SIZES, ...added])

        const reordered = [...added, ...SIZES].reverse()
        await updateAttribute(id, {
          id: await attributeId(id, "Beden"),
          order: reordered,
        })
        await expectOrder(id, "Beden", reordered)
      })

      it("follows the order when values are added in the middle", async () => {
        const id = await createProduct(
          [{ title: "Beden", type: "multi_select", values: ["S", "XL"], is_variant_axis: true }],
          variantsFor("Beden", ["S", "XL"])
        )
        await updateAttribute(id, {
          id: await attributeId(id, "Beden"),
          add: [{ value: "M" }, { value: "L" }],
          order: ["S", "M", "L", "XL"],
        })
        await expectOrder(id, "Beden", ["S", "M", "L", "XL"])
      })

      it("keeps the order of an axis the seller adds to an existing product", async () => {
        const id = await createProduct([], [])
        await api.post(
          `/vendor/products/${id}/attributes/batch`,
          {
            add: [
              { title: "Numara", type: "multi_select", values: NUMBERS, is_variant_axis: true },
            ],
          },
          headers
        )
        await expectOrder(id, "Numara", NUMBERS)
      })

      it("uses the catalog order for a catalog attribute, with and without ranks", async () => {
        const color = await createGlobalAxis(
          `Renk ${counter}`,
          COLORS.map((name) => ({ name }))
        )
        const number = await createGlobalAxis(
          `Numara ${counter}`,
          [...NUMBERS].reverse().map((name) => ({ name, rank: NUMBERS.indexOf(name) }))
        )
        const id = await createProduct(
          [
            { id: color.id, value_ids: [...color.values].reverse().map((v) => v.id) },
            { id: number.id, value_ids: number.values.map((v) => v.id) },
          ],
          [{ title: "x", options: { [color.name]: COLORS[0], [number.name]: NUMBERS[0] } }]
        )
        await expectOrder(id, color.name, COLORS)
        await expectOrder(id, number.name, NUMBERS)
      })

      it("follows the admin reordering and extending a catalog attribute", async () => {
        const color = await createGlobalAxis(
          `Renk ${counter}`,
          COLORS.map((name) => ({ name }))
        )
        const ids = idsByName(color)
        const id = await createProduct(
          [{ id: color.id, value_ids: COLORS.map((name) => ids.get(name)) }],
          [{ title: "x", options: { [color.name]: COLORS[0] } }]
        )

        const reversed = [...COLORS].reverse()
        await api.post(
          `/admin/product-attributes/${color.id}/values`,
          { values: reversed.map((name, rank) => ({ id: ids.get(name), name, rank })) },
          adminHeaders
        )
        await expectOrder(id, color.name, reversed)

        // One value moved through the single-value route.
        await api.post(
          `/admin/product-attributes/${color.id}/values/${ids.get(reversed[0])}`,
          { rank: 100 },
          adminHeaders
        )
        const moved = [...reversed.slice(1), reversed[0]]
        await expectOrder(id, color.name, moved)

        const added = ["Haki", "Gri", "Altin", "Bakir"]
        await api.post(
          `/admin/product-attributes/${color.id}/values`,
          { values: added.map((name) => ({ name })) },
          adminHeaders
        )
        const addedIds = idsByName(await globalAxis(color.id))
        await updateAttribute(id, {
          id: color.id,
          add: [...added].reverse().map((name) => addedIds.get(name)),
        })
        await expectOrder(id, color.name, [...moved, ...added])
      })

      it("keeps the order after a catalog value is deleted", async () => {
        const color = await createGlobalAxis(
          `Renk ${counter}`,
          COLORS.map((name) => ({ name }))
        )
        const ids = idsByName(color)
        const used = COLORS.slice(0, 5)
        const id = await createProduct(
          [{ id: color.id, value_ids: used.map((name) => ids.get(name)) }],
          [{ title: "x", options: { [color.name]: COLORS[0] } }]
        )
        await api.delete(
          `/admin/product-attributes/${color.id}/values/${ids.get(COLORS[6])}`,
          adminHeaders
        )
        await expectOrder(id, color.name, used)
      })

      it("renames a catalog value on the products that use it", async () => {
        const color = await createGlobalAxis(
          `Renk ${counter}`,
          COLORS.map((name) => ({ name }))
        )
        const ids = idsByName(color)
        const id = await createProduct(
          [{ id: color.id, value_ids: COLORS.map((name) => ids.get(name)) }],
          [{ title: "x", options: { [color.name]: COLORS[2] } }]
        )

        // Through the list route.
        await api.post(
          `/admin/product-attributes/${color.id}/values`,
          { values: [{ id: ids.get(COLORS[2]), name: "Bordo" }] },
          adminHeaders
        )
        // Through the single-value route.
        await api.post(
          `/admin/product-attributes/${color.id}/values/${ids.get(COLORS[3])}`,
          { name: "Gri" },
          adminHeaders
        )
        const expected = [...COLORS]
        expected[2] = "Bordo"
        expected[3] = "Gri"
        await expectOrder(id, color.name, expected)

        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const {
          data: [variant],
        } = await query.graph({
          entity: "product_variant",
          fields: ["options.value"],
          filters: { product_id: id },
        })
        expect(variant.options.map((o: { value: string }) => o.value)).toEqual(["Bordo"])
      })

      it("keeps the admin's order on a product the admin creates", async () => {
        const res = await api.post(
          `/admin/products`,
          {
            title: `Admin sira ${counter}`,
            status: "published",
            seller_ids: [sellerId],
            shipping_profile_id: profileId,
            attributes: [
              { title: "Beden", type: "multi_select", values: SIZES, is_variant_axis: true },
            ],
            variants: variantsFor("Beden", SIZES),
          },
          adminHeaders
        )
        const id: string = res.data.product.id
        await sell(id)
        await expectOrder(id, "Beden", SIZES)
      })

      it("lists variants added later after the existing ones", async () => {
        const id = await createProduct(
          [{ title: "Beden", type: "multi_select", values: SIZES, is_variant_axis: true }],
          variantsFor("Beden", SIZES.slice(0, 4))
        )
        await api.post(
          `/vendor/products/${id}/variants`,
          { title: SIZES[5], options: { Beden: SIZES[5] } },
          headers
        )
        await api.post(
          `/admin/products/${id}/variants`,
          { title: SIZES[4], options: { Beden: SIZES[4] } },
          adminHeaders
        )
        const expected = [...SIZES.slice(0, 4), SIZES[5], SIZES[4]]
        expect((await storeProduct(id)).variants.map((v) => v.title)).toEqual(expected)
        const listed = await api.get(
          `/vendor/products/${id}/variants?order=variant_rank`,
          headers
        )
        expect(listed.data.variants.map((v: VariantRow) => v.title)).toEqual(expected)
      })

      it("stocks every variant when the panel sends the same rank twice", async () => {
        const location = (
          await api.post(`/vendor/stock-locations`, { name: "Depo" }, headers)
        ).data.stock_location.id
        const row = (size: string, variant_rank: number, quantity: number) => ({
          title: size,
          options: { Beden: size },
          variant_rank,
          inventory: [{ location_id: location, quantity }],
        })
        const id = await createProduct(
          [{ title: "Beden", type: "multi_select", values: ["S", "L", "XL"], is_variant_axis: true }],
          [row("S", 0, 1), row("L", 2, 2), row("XL", 2, 3)]
        )
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const { data } = await query.graph({
          entity: "product_variant",
          fields: [
            "title",
            "variant_rank",
            "inventory_items.inventory.location_levels.stocked_quantity",
          ],
          filters: { product_id: id },
        })
        const rows = data
          .map((variant: {
            title: string
            variant_rank: number
            inventory_items: {
              inventory: { location_levels: { stocked_quantity: number }[] }
            }[]
          }) => [
            variant.title,
            variant.variant_rank,
            variant.inventory_items[0]?.inventory.location_levels[0]?.stocked_quantity,
          ])
          .sort((a, b) => Number(a[1]) - Number(b[1]))
        expect(rows).toEqual([
          ["S", 0, 1],
          ["L", 1, 2],
          ["XL", 2, 3],
        ])
      })

      it("ranks the values stored before ranks existed, once", async () => {
        const axis = await createGlobalAxis(
          `Renk ${counter}`,
          COLORS.map((name) => ({ name }))
        )
        const shuffled = ["XL", "Tek", "S", "XXL", "M", "XS", "L"]
        const id = await createProduct(
          [
            { title: "Beden", type: "multi_select", values: shuffled, is_variant_axis: true },
            { id: axis.id, value_ids: axis.values.map((value) => value.id) },
          ],
          [{ title: "x", options: { Beden: "S", [axis.name]: COLORS[0] } }]
        )

        const productService = container.resolve<IProductModuleService>(Modules.PRODUCT)
        const attributeService = container.resolve(MercurModules.PRODUCT_ATTRIBUTE)
        const unranked: UpdateProductOptionValueDTO & { rank: null } = { rank: null }
        await productService.updateProductOptionValues(
          { option: { title: ["Beden", axis.name] } },
          unranked
        )
        const own = await attributeService.listProductAttributeValues({
          attribute_id: await attributeId(id, "Beden"),
        })
        await attributeService.updateProductAttributeValues(
          own.map((value: { id: string }) => ({ id: value.id, rank: 0 }))
        )

        const sizes = ["XS", "S", "M", "L", "XL", "XXL", "Tek"]
        // Without a rank every reader falls back to the same order.
        await expectOrder(id, "Beden", sizes)

        const args = { container, args: [] }
        await backfillOptionValueRanks(args)
        await expectOrder(id, "Beden", sizes)
        await expectOrder(id, axis.name, COLORS)

        const ranks = async () =>
          (await productService.listProductOptionValues({}, { take: null })).map(
            (value: { id: string; rank?: number | null }) => [value.id, value.rank]
          )
        const first = await ranks()
        await backfillOptionValueRanks(args)
        expect(await ranks()).toEqual(first)
      })

      const importCsv = (handle: string, option: string, sizes: string[]) => {
        const form = new FormData()
        form.append(
          "file",
          new Blob(
            [
              [
                "Product Handle,Product Title,Product Status,Shipping Profile Id,Variant Title,Variant Option 1 Name,Variant Option 1 Value,Variant Price USD",
                ...sizes.map(
                  (size) =>
                    `${handle},CSV Sira,published,${profileId},${size},${option},${size},10`
                ),
              ].join("\n"),
            ],
            { type: "text/csv" }
          ),
          "urunler.csv"
        )
        return api.post(`/vendor/products/import`, form, headers)
      }

      const importedId = async (handle: string): Promise<string> => {
        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const {
          data: [product],
        } = await query.graph({
          entity: "product",
          fields: ["id"],
          filters: { handle },
        })
        await sell(product.id)
        return product.id
      }

      it("keeps the row order of a CSV import", async () => {
        const handle = `csv-sira-${counter}`
        const res = await importCsv(handle, "Beden", SIZES)
        expect(res.status).toEqual(200)
        const id = await importedId(handle)
        await expectOrder(id, "Beden", SIZES)
        expect((await storeProduct(id)).variants.map((v) => v.title)).toEqual(SIZES)
      })

      it("uses the catalog attribute for a CSV option of the same name", async () => {
        const axis = await createGlobalAxis(
          `Numara ${counter}`,
          NUMBERS.map((name) => ({ name }))
        )
        const handle = `csv-katalog-${counter}`
        const res = await importCsv(handle, axis.name, ["41", "39", "37", "40"])
        expect(res.status).toEqual(200)
        const id = await importedId(handle)
        await expectOrder(id, axis.name, ["37", "39", "40", "41"])
        expect(await attributeId(id, axis.name)).toEqual(axis.id)
      })
    })
  },
})
