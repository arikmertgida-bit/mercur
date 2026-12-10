import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { IProductModuleService, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { mapWithConcurrency } from "@mercurjs/core/utils/sequential"
import { createSellerUser } from "../../../helpers/create-seller-user"
import { syncTestCustomFields } from "../../../helpers/custom-fields"
import { createVendorProduct } from "../../../helpers/create-product"

jest.setTimeout(60000)

const PARALLEL_READS = 4

medusaIntegrationTestRunner({
  testSuite: ({ getContainer, api }) => {
    describe("Vendor - Promotion rule attribute options", () => {
      let appContainer: MedusaContainer
      let headers: any

      beforeAll(async () => {
        appContainer = getContainer()
        const seller = await createSellerUser(appContainer, {
          email: "rule-attrs-seller@test.com",
          name: "Rule Attrs Seller",
        })
        headers = seller.headers
      })

      beforeEach(async () => {
        await syncTestCustomFields(appContainer)
      })

      const idsOf = (attributes: any[]) => attributes.map((a) => a.id)

      it("exposes the general rule attributes", async () => {
        const response = await api.get(
          `/vendor/promotions/rule-attribute-options/rules?promotion_type=standard&application_method_type=percentage`,
          headers
        )

        expect(response.status).toEqual(200)
        const ids = idsOf(response.data.attributes)
        expect(ids).toEqual(
          expect.arrayContaining([
            "customer_group",
            "region",
            "country",
            "sales_channel",
            "currency_code",
          ])
        )
      })

      it("marks currency_code required for fixed and optional for percentage", async () => {
        const fixed = await api.get(
          `/vendor/promotions/rule-attribute-options/rules?promotion_type=standard&application_method_type=fixed`,
          headers
        )
        const percentage = await api.get(
          `/vendor/promotions/rule-attribute-options/rules?promotion_type=standard&application_method_type=percentage`,
          headers
        )

        const fixedCurrency = fixed.data.attributes.find(
          (a: any) => a.id === "currency_code"
        )
        const pctCurrency = percentage.data.attributes.find(
          (a: any) => a.id === "currency_code"
        )

        expect(fixedCurrency.required).toBe(true)
        expect(fixedCurrency.disguised).toBe(true)
        expect(pctCurrency.required).toBe(false)
      })

      it("exposes item target-rule attributes with the in/eq/ne operators", async () => {
        const response = await api.get(
          `/vendor/promotions/rule-attribute-options/target-rules?promotion_type=standard&application_method_target_type=items`,
          headers
        )

        expect(response.status).toEqual(200)
        const attributes = response.data.attributes
        const ids = idsOf(attributes)
        expect(ids).toEqual(
          expect.arrayContaining([
            "product",
            "product_category",
            "product_collection",
            "product_type",
            "product_tag",
          ])
        )

        expect(ids).not.toContain("offer")

        const product = attributes.find((a: any) => a.id === "product")
        expect(product.value).toEqual("items.product.id")
        const operatorIds = product.operators.map((o: any) => o.id)
        expect(operatorIds).toEqual(
          expect.arrayContaining(["in", "eq", "ne"])
        )
      })

      it("maps each item attribute to its query path", async () => {
        const response = await api.get(
          `/vendor/promotions/rule-attribute-options/target-rules?promotion_type=standard&application_method_target_type=items`,
          headers
        )
        const byId = Object.fromEntries(
          response.data.attributes.map((a: any) => [a.id, a.value])
        )
        expect(byId.product_category).toEqual("items.product.categories.id")
        expect(byId.product_collection).toEqual("items.product.collection_id")
        expect(byId.product_type).toEqual("items.product.type_id")
        expect(byId.product_tag).toEqual("items.product.tags.id")
      })

      it("swaps to shipping option type attributes for shipping_methods target", async () => {
        const response = await api.get(
          `/vendor/promotions/rule-attribute-options/target-rules?promotion_type=standard&application_method_target_type=shipping_methods`,
          headers
        )

        expect(response.status).toEqual(200)
        const ids = idsOf(response.data.attributes)
        expect(ids).toContain("shipping_option_type")
        expect(ids).not.toContain("offer")

        const attr = response.data.attributes.find(
          (a: any) => a.id === "shipping_option_type"
        )
        expect(attr.value).toEqual(
          "shipping_methods.shipping_option.shipping_option_type_id"
        )
      })

      it("adds the buyget disguised quantity rules for buyget promotions", async () => {
        const buyRules = await api.get(
          `/vendor/promotions/rule-attribute-options/buy-rules?promotion_type=buyget&application_method_target_type=items`,
          headers
        )
        const targetRules = await api.get(
          `/vendor/promotions/rule-attribute-options/target-rules?promotion_type=buyget&application_method_target_type=items`,
          headers
        )

        const buyIds = idsOf(buyRules.data.attributes)
        expect(buyIds).toContain("product")
        expect(buyIds).toContain("buy_rules_min_quantity")

        const minQty = buyRules.data.attributes.find(
          (a: any) => a.id === "buy_rules_min_quantity"
        )
        expect(minQty.disguised).toBe(true)
        expect(minQty.field_type).toEqual("number")

        const targetIds = idsOf(targetRules.data.attributes)
        expect(targetIds).toContain("apply_to_quantity")
      })

      it("does not expose buyget quantity rules for standard promotions", async () => {
        const response = await api.get(
          `/vendor/promotions/rule-attribute-options/buy-rules?promotion_type=standard&application_method_target_type=items`,
          headers
        )
        const ids = idsOf(response.data.attributes)
        expect(ids).not.toContain("buy_rules_min_quantity")
      })

      it("rejects an unknown rule type", async () => {
        const error = await api
          .get(
            `/vendor/promotions/rule-attribute-options/not-a-rule-type?promotion_type=standard`,
            headers
          )
          .catch((e) => e)

        expect(error.response.status).toEqual(400)
      })

      it("offers every visible category to each seller, never a requested one", async () => {
        const first = await createSellerUser(appContainer, {
          email: "rule-category-first@test.com",
          name: "Rule Category First",
          autoApprove: true,
        })
        const second = await createSellerUser(appContainer, {
          email: "rule-category-second@test.com",
          name: "Rule Category Second",
          autoApprove: true,
        })
        const [platformCategory] = await appContainer
          .resolve<IProductModuleService>(Modules.PRODUCT)
          .createProductCategories([
            { name: "Rule Platform Category", handle: "rule-platform-category", is_active: true },
          ])
        const requested = await api.post(
          `/vendor/requests/product-categories`,
          { name: "Rule Requested Category", handle: "rule-requested-category", is_active: true },
          second.headers
        )
        expect(requested.status).toEqual(201)

        const categoryValues = async (sellerHeaders: typeof headers): Promise<string[]> => {
          const response = await api.get(
            `/vendor/promotions/rule-value-options/target-rules/product_category?limit=50&offset=0&application_method_target_type=items`,
            sellerHeaders
          )
          expect(response.status).toEqual(200)
          return response.data.values.map((v: { value: string }) => v.value)
        }

        for (const values of await Promise.all([
          categoryValues(first.headers),
          categoryValues(second.headers),
        ])) {
          expect(values).toContain(platformCategory.id)
          expect(values).not.toContain(requested.data.request.id)
        }
      })

      it("returns global rule value options for non seller-scoped attributes", async () => {
        const responses = await mapWithConcurrency(
          ["region", "currency_code", "sales_channel"],
          PARALLEL_READS,
          async (attribute): Promise<{ status: number; valuesIsArray: boolean }> => {
            const response = await api.get(
              `/vendor/promotions/rule-value-options/rules/${attribute}?limit=10&offset=0&application_method_target_type=items`,
              headers
            )
            return { status: response.status, valuesIsArray: Array.isArray(response.data.values) }
          }
        )

        for (const { status, valuesIsArray } of responses) {
          expect(status).toEqual(200)
          expect(valuesIsArray).toBe(true)
        }
      })

      it("offers only the seller's own products as product rule values", async () => {
        const own = await createSellerUser(appContainer, {
          email: "rule-values-own@test.com",
          name: "Rule Values Own",
          autoApprove: true,
        })
        const ownProduct = await createVendorProduct(api, own.headers, {
          title: "Own Rule Product",
        })
        const other = await createSellerUser(appContainer, {
          email: "rule-values-other@test.com",
          name: "Rule Values Other",
          autoApprove: true,
        })
        const otherProduct = await createVendorProduct(api, other.headers, {
          title: "Other Rule Product",
        })

        const response = await api.get(
          `/vendor/promotions/rule-value-options/target-rules/product?limit=50&offset=0&application_method_target_type=items`,
          own.headers
        )

        expect(response.status).toEqual(200)
        const values = response.data.values.map((v: any) => v.value)
        expect(values).toContain(ownProduct.id)
        expect(values).not.toContain(otherProduct.id)
        expect(
          response.data.values.find((v: any) => v.value === ownProduct.id).label
        ).toEqual("Own Rule Product")
      })
    })
  },
})
