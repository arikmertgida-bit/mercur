import { zodResolver } from "@hookform/resolvers/zod"
import { InformationCircleSolid } from "@medusajs/icons"
import { Button, Divider, Heading, Input, Tooltip, toast } from "@medusajs/ui"
import i18next from "i18next"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { z } from "zod"

import { useEffect, useMemo } from "react"
import type { HttpTypes as VendorHttpTypes } from "@mercurjs/types"
import { AttributeType } from "@mercurjs/types/product"
import { MercurFeatureFlags } from "@mercurjs/types/feature-flags"

import { Form } from "@components/common/form"
import { AttributeValueInput } from "@components/inputs/attribute-value-input"
import { CountrySelect } from "@components/inputs/country-select"
import { RouteDrawer, useRouteModal } from "@components/modals"
import { KeyboundForm } from "@components/utilities/keybound-form"
import { useFeatureFlags, useRegions } from "@hooks/api"
import { useUpdateProductVariant } from "@hooks/api/products"
import {
  transformNullableFormValue,
  transformNullableFormNumber,
} from "@lib/form-helpers"
import { optionalFloat } from "@lib/validation"

type ProductEditVariantFormProps = {
  product: VendorHttpTypes.VendorProduct
  variant: VendorHttpTypes.VendorProductVariant
}

const ProductEditVariantSchema = z.object({
  title: z.string().min(1, { error: () => i18next.t("products.variant.validation.titleRequired") }),
  // Read-only in this form (see the SKU-block inputs below) — kept in the
  // schema only so `defaultValues` stays typed against the real variant.
  sku: z.string().optional(),
  ean: z.string().optional(),
  upc: z.string().optional(),
  barcode: z.string().optional(),
  weight: optionalFloat,
  height: optionalFloat,
  width: optionalFloat,
  length: optionalFloat,
  mid_code: z.string().optional(),
  hs_code: z.string().optional(),
  origin_country: z.string().min(1, { error: () => i18next.t("validation.requiredField") }),
  prices: z
    .record(z.string(), z.union([
    z.literal(""),
    // A grid cell registers its field with `undefined` before anything is
    // typed; that is a blank too, not an invalid number (which would also
    // stop the object-level price/stock rules from running at all).
    z.undefined().transform((): "" => ""),
    z.union([z.number(), z.string()]).transform(Number).pipe(z.number().min(0)),
  ]))
    .optional(),
  options: z
    .record(
      z.string(),
      z.string().min(1, { error: () => i18next.t("products.variant.validation.optionRequired") })
    )
    .optional(),
})

export const ProductEditVariantForm = ({
  variant,
  product,
}: ProductEditVariantFormProps) => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()

  const { feature_flags } = useFeatureFlags()
  const isProductRequestEnabled =
    !!feature_flags?.[MercurFeatureFlags.PRODUCT_REQUEST]

  // Every region's currency, matching the create wizard's own variant grid —
  // a variant's price applies across the whole marketplace, not just the
  // seller's onboarding currency.
  const { regions } = useRegions({ limit: 9999 })
  const currencies = useMemo(
    () => Array.from(new Set((regions ?? []).map((region) => region.currency_code))),
    [regions],
  )

  const variantPrices = useMemo(() => variant.prices ?? [], [variant.prices])
  const defaultPrices = useMemo(
    () =>
      currencies.reduce<Record<string, string>>((acc, currency) => {
        const existing = variantPrices.find((p) => p.currency_code === currency)
        acc[currency] = existing ? String(existing.amount) : ""
        return acc
      }, {}),
    [currencies, variantPrices],
  )

  const variantAttributes =
    product.attributes?.filter((a) => a.is_variant_axis) ?? []

  // Form fields are keyed by attribute handle/id; the submit payload
  // translates them to option titles (= attribute names) — the shape
  // the stock Medusa variant route expects under `options`. Prefill
  // from the existing variant.options[] (Medusa-side option-value
  // pairing, matched to the attribute by option title = attribute name).
  const defaultOptions = variantAttributes.reduce<Record<string, string>>(
    (acc, attribute) => {
      const key = attribute.handle ?? attribute.id
      const matched = variant.options?.find(
        (o) => o.option?.title === attribute.name,
      )
      acc[key] = matched?.value ?? ""
      return acc
    },
    {},
  )

  const form = useForm({
    defaultValues: {
      title: variant.title || "",
      sku: variant.sku || "",
      ean: variant.ean || "",
      upc: variant.upc || "",
      barcode: variant.barcode || "",
      weight: variant.weight || "",
      height: variant.height || "",
      width: variant.width || "",
      length: variant.length || "",
      mid_code: variant.mid_code || "",
      hs_code: variant.hs_code || "",
      origin_country: variant.origin_country || "",
      prices: defaultPrices,
      options: defaultOptions,
    },
    resolver: zodResolver(ProductEditVariantSchema),
  })

  // `regions` (and therefore `currencies`/`defaultPrices`) can still be
  // loading when `useForm` captures its initial `defaultValues` — RHF only
  // reads that snapshot once, so once the currency list actually arrives the
  // price inputs are seeded explicitly instead of staying blank.
  useEffect(() => {
    if (!Object.keys(defaultPrices).length) return
    form.setValue("prices", defaultPrices, { shouldDirty: false })
  }, [defaultPrices, form])

  const { mutateAsync, isPending } = useUpdateProductVariant(
    variant.product_id ?? "",
    variant.id,
  )

  const handleSubmit = form.handleSubmit(async (data) => {
    const {
      title,
      weight,
      height,
      width,
      length,
      options,
      prices,
      mid_code,
      hs_code,
      origin_country,
    } = data

    // SKU/EAN/UPC/Barcode are read-only in this form (see the disabled
    // inputs below) and are intentionally never sent — the backend no
    // longer even accepts them on this route once set at creation.
    const nullableData = {
      mid_code: transformNullableFormValue(mid_code),
      hs_code: transformNullableFormValue(hs_code),
      origin_country: transformNullableFormValue(origin_country),
    }

    // Backend keys options by option title (= attribute name). Form
    // keys by handle/id; remap and drop empties.
    const cleanedOptions = variantAttributes.reduce<Record<string, string>>(
      (acc, attr) => {
        const fieldKey = attr.handle ?? attr.id
        const v = options?.[fieldKey]
        if (v && attr.name) acc[attr.name] = v
        return acc
      },
      {},
    )

    // Only currencies the seller actually filled in are sent — an existing
    // price's `id` is carried along so the backend updates that record in
    // place instead of creating a duplicate.
    const priceEntries = currencies.reduce<
      { id?: string; amount: number; currency_code: string }[]
    >((acc, currency) => {
      const value = prices?.[currency]
      if (value === undefined || value === "") return acc

      const existing = variantPrices.find((p) => p.currency_code === currency)
      acc.push({
        currency_code: currency,
        amount: Number(value),
        ...(existing?.id ? { id: existing.id } : {}),
      })
      return acc
    }, [])

    await mutateAsync(
      {
        weight: transformNullableFormNumber(weight),
        height: transformNullableFormNumber(height),
        width: transformNullableFormNumber(width),
        length: transformNullableFormNumber(length),
        title,
        options: Object.keys(cleanedOptions).length
          ? cleanedOptions
          : undefined,
        prices: priceEntries.length ? priceEntries : undefined,
        ...nullableData,
      },
      {
        onSuccess: () => {
          handleSuccess("../")
          toast.success(
            isProductRequestEnabled
              ? t("products.edit.requestSuccessToast")
              : t("products.variant.edit.success"),
          )
        },
        onError: (error) => {
          toast.error(error.message)
        },
      },
    )
  })

  return (
    <RouteDrawer.Form form={form}>
      <KeyboundForm
        onSubmit={handleSubmit}
        className="flex size-full flex-col overflow-hidden"
      >
        <RouteDrawer.Body className="flex size-full flex-col gap-y-8 overflow-auto">
          <div className="flex flex-col gap-y-4">
            <Form.Field
              control={form.control}
              name="title"
              render={({ field }) => {
                return (
                  <Form.Item>
                    <Form.Label>{t("fields.title")}</Form.Label>
                    <Form.Control>
                      <Input {...field} />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )
              }}
            />
            {variantAttributes.map((attribute) => {
              const fieldKey = attribute.handle ?? attribute.id
              return (
                <Form.Field
                  key={attribute.id}
                  control={form.control}
                  name={`options.${fieldKey}`}
                  render={({ field: { value, onChange } }) => {
                    return (
                      <Form.Item>
                        <Form.Label>{attribute.name}</Form.Label>
                        <Form.Control>
                          <AttributeValueInput
                            type={AttributeType.SINGLE_SELECT}
                            value={typeof value === "string" ? value : ""}
                            onChange={onChange}
                            availableValues={(attribute.values ?? []).map(
                              (v) => ({
                                id: v.id,
                                name: v.name,
                              }),
                            )}
                          />
                        </Form.Control>
                        <Form.ErrorMessage />
                      </Form.Item>
                    )
                  }}
                />
              )
            })}
          </div>
          <div className="flex flex-col gap-y-4">
            {currencies.map((currency) => (
              <Form.Field
                key={currency}
                control={form.control}
                name={`prices.${currency}`}
                render={({ field }) => {
                  return (
                    <Form.Item>
                      <Form.Label optional>
                        {t("fields.price")} ({currency.toUpperCase()})
                      </Form.Label>
                      <Form.Control>
                        <Input type="number" {...field} />
                      </Form.Control>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )
                }}
              />
            ))}
          </div>
          <Divider />
          <div className="flex flex-col gap-y-8">
            <div className="flex flex-col gap-y-4">
              <Form.Field
                control={form.control}
                name="sku"
                render={({ field }) => {
                  return (
                    <Form.Item>
                      <Form.Label optional>{t("fields.sku")}</Form.Label>
                      <Form.Control>
                        <Input {...field} disabled />
                      </Form.Control>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )
                }}
              />
              <Form.Field
                control={form.control}
                name="ean"
                render={({ field }) => {
                  return (
                    <Form.Item>
                      <Form.Label optional>{t("fields.ean")}</Form.Label>
                      <Form.Control>
                        <Input {...field} disabled />
                      </Form.Control>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )
                }}
              />
              <Form.Field
                control={form.control}
                name="upc"
                render={({ field }) => {
                  return (
                    <Form.Item>
                      <Form.Label optional>{t("fields.upc")}</Form.Label>
                      <Form.Control>
                        <Input {...field} disabled />
                      </Form.Control>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )
                }}
              />
              <Form.Field
                control={form.control}
                name="barcode"
                render={({ field }) => {
                  return (
                    <Form.Item>
                      <Form.Label optional>{t("fields.barcode")}</Form.Label>
                      <Form.Control>
                        <Input {...field} disabled />
                      </Form.Control>
                      <Form.ErrorMessage />
                    </Form.Item>
                  )
                }}
              />
            </div>
          </div>
          <Divider />
          <div className="flex flex-col gap-y-4">
            <div className="flex items-center gap-x-1">
              <Heading level="h2">{t("products.attributes")}</Heading>
              <Tooltip content={t("products.variant.edit.attributesTooltip")}>
                <InformationCircleSolid className="text-ui-fg-muted" />
              </Tooltip>
            </div>
            <Form.Field
              control={form.control}
              name="weight"
              render={({ field }) => {
                return (
                  <Form.Item>
                    <Form.Label optional>{t("fields.weight")} (kg)</Form.Label>
                    <Form.Control>
                      <Input type="number" step="any" min="0" {...field} />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )
              }}
            />
            <Form.Field
              control={form.control}
              name="width"
              render={({ field }) => {
                return (
                  <Form.Item>
                    <Form.Label optional>{t("fields.width")} (m)</Form.Label>
                    <Form.Control>
                      <Input type="number" step="any" min="0" {...field} />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )
              }}
            />
            <Form.Field
              control={form.control}
              name="length"
              render={({ field }) => {
                return (
                  <Form.Item>
                    <Form.Label optional>{t("fields.length")} (m)</Form.Label>
                    <Form.Control>
                      <Input type="number" step="any" min="0" {...field} />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )
              }}
            />
            <Form.Field
              control={form.control}
              name="height"
              render={({ field }) => {
                return (
                  <Form.Item>
                    <Form.Label optional>{t("fields.height")} (m)</Form.Label>
                    <Form.Control>
                      <Input type="number" step="any" min="0" {...field} />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )
              }}
            />
            <Form.Field
              control={form.control}
              name="mid_code"
              render={({ field }) => {
                return (
                  <Form.Item>
                    <Form.Label optional>{t("fields.midCode")}</Form.Label>
                    <Form.Control>
                      <Input {...field} />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )
              }}
            />
            <Form.Field
              control={form.control}
              name="hs_code"
              render={({ field }) => {
                return (
                  <Form.Item>
                    <Form.Label optional>{t("fields.hsCode")}</Form.Label>
                    <Form.Control>
                      <Input {...field} />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )
              }}
            />
            <Form.Field
              control={form.control}
              name="origin_country"
              render={({ field }) => {
                return (
                  <Form.Item>
                    <Form.Label>
                      {t("fields.countryOfOrigin")}
                    </Form.Label>
                    <Form.Control>
                      <CountrySelect {...field} />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )
              }}
            />
          </div>
        </RouteDrawer.Body>
        <RouteDrawer.Footer>
          <div className="flex items-center justify-end gap-x-2">
            <RouteDrawer.Close asChild>
              <Button variant="secondary" size="small">
                {t("actions.cancel")}
              </Button>
            </RouteDrawer.Close>
            <Button type="submit" size="small" isLoading={isPending}>
              {t("actions.save")}
            </Button>
          </div>
        </RouteDrawer.Footer>
      </KeyboundForm>
    </RouteDrawer.Form>
  )
}
