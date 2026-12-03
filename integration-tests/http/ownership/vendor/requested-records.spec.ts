import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  IOrderModuleService,
  IProductModuleService,
  ISalesChannelModuleService,
  MedusaContainer,
} from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { adminHeaders, createAdminUser, generatePublishableKey, generateStoreHeaders } from "../../../helpers/create-admin-user"
import { syncTestCustomFields } from "../../../helpers/custom-fields"
import { seedSellerProductWithShipping } from "../../../helpers/split-order-checkout"

jest.setTimeout(180000)

type Headers = { headers: Record<string, string> }
type Seed = Awaited<ReturnType<typeof seedSellerProductWithShipping>>
type Row = { id: string; category_children?: Row[] }

type Requested = { tag: string; type: string; category: string; collection: string }

/**
 * A tag, type, category or collection a seller asks for through "Talep Et"
 * stays hidden from every seller (the one who asked too) and from the store
 * until an admin accepts it; no product can use it meanwhile.
 */
medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api, dbConnection }) => {
    describe("Requested catalog records stay hidden until accepted", () => {
      let container: MedusaContainer
      let own: Seed
      let foreign: Seed
      let requested: Requested
      let visible: Requested & { parent: string }
      let storeHeaders: Headers

      const statusOf = async (request: Promise<{ status: number }>): Promise<number> =>
        (await request.catch((e) => e.response)).status

      const idsOf = (rows: Row[]): string[] => rows.map((row) => row.id)

      const requestId = async (path: string, body: object, headers: Headers): Promise<string> => {
        const response = await api.post(`/vendor/requests/${path}`, body, headers)
        expect(response.status).toEqual(201)
        return response.data.request.id
      }

      beforeAll(async () => {
        container = getContainer()
      })

      beforeEach(async () => {
        await syncTestCustomFields(container)
        await createAdminUser(dbConnection, adminHeaders, container)
        storeHeaders = generateStoreHeaders({
          publishableKey: await generatePublishableKey(container),
        })

        const salesChannelId = (
          await container
            .resolve<ISalesChannelModuleService>(Modules.SALES_CHANNEL)
            .createSalesChannels({ name: "Requested Records Channel" })
        ).id
        const seed = { container, api, salesChannelId, stocked: 10, price: 100 }
        own = await seedSellerProductWithShipping({ ...seed, email: "own@test.com", name: "Own" })
        foreign = await seedSellerProductWithShipping({
          ...seed,
          email: "foreign@test.com",
          name: "Foreign",
        })

        const products = container.resolve<IProductModuleService>(Modules.PRODUCT)
        const [parent] = await products.createProductCategories([
          { name: "Platform Parent", handle: "platform-parent", is_active: true },
        ])
        const [category] = await products.createProductCategories([
          { name: "Platform Child", handle: "platform-child", is_active: true, parent_category_id: parent.id },
        ])
        const [tag] = await products.createProductTags([{ value: "platform-tag" }])
        const [type] = await products.createProductTypes([{ value: "platform-type" }])
        const [collection] = await products.createProductCollections([
          { title: "Platform Collection", handle: "platform-collection" },
        ])
        visible = { parent: parent.id, category: category.id, tag: tag.id, type: type.id, collection: collection.id }

        requested = {
          tag: await requestId("product-tags", { value: "requested-tag" }, foreign.headers),
          type: await requestId("product-types", { value: "requested-type" }, foreign.headers),
          category: await requestId(
            "product-categories",
            { name: "Requested Category", handle: "requested-category", is_active: true, parent_category_id: parent.id },
            foreign.headers
          ),
          collection: await requestId(
            "product-collections",
            { title: "Requested Collection", handle: "requested-collection" },
            foreign.headers
          ),
        }
      })

      const listPaths: [keyof Requested, string, string][] = [
        ["tag", "/vendor/product-tags", "product_tags"],
        ["type", "/vendor/product-types", "product_types"],
        ["category", "/vendor/product-categories", "product_categories"],
        ["collection", "/vendor/collections", "collections"],
      ]

      it("does not list or read a requested record for any seller, the requester included", async () => {
        const checkPath = async (
          seller: Seed,
          [key, path, field]: [keyof Requested, string, string]
        ) => {
          const listed = idsOf((await api.get(`${path}?limit=500`, seller.headers)).data[field])
          expect({ path, hidden: listed.includes(requested[key]) }).toEqual({ path, hidden: false })
          expect({ path, shown: listed.includes(visible[key]) }).toEqual({ path, shown: true })

          expect({ path, status: await statusOf(api.get(`${path}/${requested[key]}`, seller.headers)) }).toEqual({
            path,
            status: 404,
          })
          expect((await api.get(`${path}/${visible[key]}`, seller.headers)).status).toEqual(200)
        }
        const checkParent = async (seller: Seed) => {
          const parent = (
            await api.get(`/vendor/product-categories/${visible.parent}?fields=id,*category_children`, seller.headers)
          ).data.product_category
          expect(idsOf(parent.category_children)).toEqual([visible.category])
        }

        await Promise.all(
          [own, foreign].flatMap((seller) => [
            ...listPaths.map((entry) => checkPath(seller, entry)),
            checkParent(seller),
          ])
        )
      })

      it("offers no requested record as a promotion rule value", async () => {
        const attributes = [
          ["product_tag", "tag"],
          ["product_type", "type"],
          ["product_collection", "collection"],
        ] as const
        await Promise.all(
          attributes.map(async ([attribute, key]) => {
            const values = (
              await api.get(
                `/vendor/promotions/rule-value-options/target-rules/${attribute}?limit=500&offset=0&application_method_target_type=items`,
                own.headers
              )
            ).data.values.map((option: { value: string }) => option.value)
            expect({ attribute, hidden: values.includes(requested[key]) }).toEqual({ attribute, hidden: false })
            expect({ attribute, shown: values.includes(visible[key]) }).toEqual({ attribute, shown: true })
          })
        )
      })

      it("cannot attach a requested record to a product", async () => {
        const productPath = `/vendor/products/${own.product.id}`
        const bodies = [
          { tags: [{ id: requested.tag }] },
          { type_id: requested.type },
          { categories: [{ id: requested.category }] },
          { collection_id: requested.collection },
        ]
        const statuses = await Promise.all(
          bodies.map(async (body) => ({ body, status: await statusOf(api.post(productPath, body, own.headers)) }))
        )
        expect(statuses).toEqual(bodies.map((body) => ({ body, status: 404 })))

        expect(
          await statusOf(
            api.post(`/vendor/product-categories/${requested.category}/products`, { add: [own.product.id] }, own.headers)
          )
        ).toEqual(404)
        expect(
          await statusOf(
            api.post(`/vendor/collections/${requested.collection}/products`, { add: [own.product.id] }, own.headers)
          )
        ).toEqual(404)
        expect(
          await statusOf(
            api.post(
              `/vendor/requests/product-categories`,
              { name: "Under Requested", handle: "under-requested", parent_category_id: requested.category },
              foreign.headers
            )
          )
        ).toEqual(404)

        const query = container.resolve(ContainerRegistrationKeys.QUERY)
        const productState = async () =>
          (
            await query.graph({
              entity: "product",
              fields: ["type_id", "collection_id", "tags.id", "categories.id"],
              filters: { id: own.product.id },
            })
          ).data[0]
        expect(await productState()).toEqual(
          expect.objectContaining({ type_id: null, collection_id: null, tags: [], categories: [] })
        )

        const attached = await api.post(
          productPath,
          {
            tags: [{ id: visible.tag }],
            type_id: visible.type,
            categories: [{ id: visible.category }],
            collection_id: visible.collection,
          },
          own.headers
        )
        expect(attached.status).toEqual(202)
        const state = await productState()
        expect(state.type_id).toEqual(visible.type)
        expect(state.collection_id).toEqual(visible.collection)
        expect(state.tags.map((tag: { id: string }) => tag.id)).toEqual([visible.tag])
        expect(state.categories.map((category: { id: string }) => category.id)).toEqual([visible.category])
      })

      it("cannot import a product that names a requested record", async () => {
        const importCsv = (columns: string, values: string) => {
          const form = new FormData()
          const csv = [
            `Product Handle,Product Title,Shipping Profile Id,Variant Title,Variant Price USD,${columns}`,
            `csv-requested,CSV Requested,${own.shippingProfileId},Default,10,${values}`,
          ].join("\n")
          form.append("file", new Blob([csv], { type: "text/csv" }), "urunler.csv")
          return api.post(`/vendor/products/import`, form, own.headers)
        }

        const imports = [
          ["Product Category 1", requested.category],
          ["Product Collection Id", requested.collection],
          ["Product Type Id", requested.type],
          ["Product Tag 1", "requested-tag"],
        ]
        const statuses = await Promise.all(
          imports.map(async ([columns, values]) => ({ columns, status: await statusOf(importCsv(columns, values)) }))
        )
        expect(statuses).toEqual(imports.map(([columns]) => ({ columns, status: 404 })))
      })

      it("hides a requested record from the store", async () => {
        const storeLists: [keyof Requested, string, string][] = [
          ["tag", "/store/product-tags", "product_tags"],
          ["type", "/store/product-types", "product_types"],
          ["category", "/store/product-categories", "product_categories"],
          ["collection", "/store/collections", "collections"],
        ]
        await Promise.all(
          storeLists.map(async ([key, path, field]) => {
            const listed = idsOf((await api.get(`${path}?limit=500`, storeHeaders)).data[field])
            expect({ path, hidden: listed.includes(requested[key]) }).toEqual({ path, hidden: false })
            expect({ path, shown: listed.includes(visible[key]) }).toEqual({ path, shown: true })
            expect({ path, status: await statusOf(api.get(`${path}/${requested[key]}`, storeHeaders)) }).toEqual({
              path,
              status: 404,
            })
          })
        )

        const parent = (
          await api.get(`/store/product-categories/${visible.parent}?fields=id,*category_children`, storeHeaders)
        ).data.product_category
        expect(idsOf(parent.category_children)).toEqual([visible.category])

        const tree = (
          await api.get(
            `/store/product-categories?id=${visible.parent}&include_descendants_tree=true`,
            storeHeaders
          )
        ).data.product_categories
        expect(tree.map((row: Row) => idsOf(row.category_children ?? []))).toEqual([[visible.category]])
      })

      it("hides inactive and internal child categories from the store", async () => {
        const products = container.resolve<IProductModuleService>(Modules.PRODUCT)
        await products.createProductCategories([
          { name: "Inactive Child", handle: "inactive-child", is_active: false, parent_category_id: visible.parent },
          { name: "Internal Child", handle: "internal-child", is_active: true, is_internal: true, parent_category_id: visible.parent },
        ])

        const parent = (
          await api.get(`/store/product-categories/${visible.parent}?fields=id,*category_children`, storeHeaders)
        ).data.product_category
        expect(idsOf(parent.category_children)).toEqual([visible.category])
      })

      it("shows a requested record once the admin accepts it", async () => {
        const accepted = await api.post(
          `/admin/requests/product_tag/${requested.tag}/accept`,
          {},
          adminHeaders
        )
        expect(accepted.status).toEqual(200)

        expect((await api.get(`/vendor/product-tags/${requested.tag}`, own.headers)).status).toEqual(200)
        expect((await api.get(`/store/product-tags/${requested.tag}`, storeHeaders)).status).toEqual(200)
        expect(
          (await api.post(`/vendor/products/${own.product.id}`, { tags: [{ id: requested.tag }] }, own.headers)).status
        ).toEqual(202)
      })

      it("keeps the client's id filter when hiding requested return reasons", async () => {
        await requestId("return-reasons", { value: "requested_reason", label: "Requested Reason" }, foreign.headers)
        const [first] = await container
          .resolve<IOrderModuleService>(Modules.ORDER)
          .createReturnReasons([
            { value: "first_reason", label: "First Reason" },
            { value: "second_reason", label: "Second Reason" },
          ])

        const vendorListed = (await api.get(`/vendor/return-reasons?id=${first.id}`, own.headers)).data.return_reasons
        expect(idsOf(vendorListed)).toEqual([first.id])
      })
    })
  },
})
