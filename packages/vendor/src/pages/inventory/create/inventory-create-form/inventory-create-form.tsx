import { zodResolver } from "@hookform/resolvers/zod"
import { z } from "zod"
import {
  Button,
  clx,
  Divider,
  Heading,
  Input,
  ProgressStatus,
  ProgressTabs,
  Text,
  Textarea,
  toast,
} from "@medusajs/ui"
import { useCallback, useEffect, useState } from "react"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { HttpTypes } from "@medusajs/types"
import { Form } from "@components/common/form"
import { SwitchBox } from "@components/common/switch-box"
import { CountrySelect } from "@components/inputs/country-select"
import {
  RouteFocusModal,
  useRouteModal,
} from "@components/modals"
import { KeyboundForm } from "@components/utilities/keybound-form"
import { useCurrentSeller } from "@hooks/api"
import {
  inventoryItemsQueryKeys,
  useCreateInventoryItem,
} from "@hooks/api/inventory"
import { fetchQuery } from "@lib/client"
import {
  transformNullableFormNumber,
  transformNullableFormValue,
} from "@lib/form-helpers"
import { generateVariantSku } from "@lib/generate-sku"
import { queryClient } from "@lib/query-client"
import { InventoryAvailabilityForm } from "./inventory-availability-form"
import {
  buildCreateInventoryItemSchema,
  CreateInventoryItemSchema,
} from "./schema"

const Tab = {
  DETAILS: "details",
  AVAILABILITY: "availability",
} as const

type Tab = (typeof Tab)[keyof typeof Tab]

const TabSchema = z.enum(Tab)

type StepStatus = {
  [key in Tab]: ProgressStatus
}

type InventoryCreateFormProps = {
  locations: HttpTypes.AdminStockLocation[]
}

export function InventoryCreateForm({ locations }: InventoryCreateFormProps) {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const { seller } = useCurrentSeller()
  const [tab, setTab] = useState<Tab>(Tab.DETAILS)

  const form = useForm<CreateInventoryItemSchema>({
    defaultValues: {
      title: "",
      sku: "",
      hs_code: "",
      weight: "",
      length: "",
      height: "",
      width: "",
      origin_country: "",
      mid_code: "",
      material: "",
      description: "",
      requires_shipping: true,
      thumbnail: "",
      locations: Object.fromEntries(
        locations.map((location) => [location.id, ""])
      ),
    },
    resolver: zodResolver(buildCreateInventoryItemSchema(t)),
  })

  const {
    trigger,
    formState: { isDirty },
  } = form

  // SKU is store-only and read-only for sellers (see the disabled input
  // below) — fill it in as soon as the seller loads, mirroring
  // products/create's generateVariantSku so every seller-minted SKU across
  // the platform follows the same convention.
  useEffect(() => {
    if (!seller || form.getValues("sku")) return

    form.setValue("sku", generateVariantSku(seller), { shouldDirty: false })
  }, [seller, form])

  const { mutateAsync: createInventoryItem, isPending: isLoading } =
    useCreateInventoryItem()

  const handleSubmit = form.handleSubmit(async (data) => {
    const { locations, weight, length, height, width, ...payload } = data

    const cleanData = {
      title: payload.title,
      description: transformNullableFormValue(payload.description, false),
      sku: transformNullableFormValue(payload.sku, false),
      hs_code: transformNullableFormValue(payload.hs_code, false),
      origin_country: transformNullableFormValue(payload.origin_country, false),
      mid_code: transformNullableFormValue(payload.mid_code, false),
      material: transformNullableFormValue(payload.material, false),
      requires_shipping: payload.requires_shipping,
      thumbnail: transformNullableFormValue(payload.thumbnail, false),
    }
    const cleanNumbers = {
      weight: transformNullableFormNumber(weight, false),
      length: transformNullableFormNumber(length, false),
      height: transformNullableFormNumber(height, false),
      width: transformNullableFormNumber(width, false),
    }

    const created = await createInventoryItem({
      ...cleanData,
      ...cleanNumbers,
    }).catch((e) => {
      toast.error(e instanceof Error ? e.message : t("general.unknownError"))
      return null
    })

    if (!created) {
      return
    }

    const { inventory_item } = created

    await fetchQuery(`/vendor/inventory-items/${inventory_item.id}/location-levels/batch`, {
        method: "POST",
        body: {
          create: Object.entries(locations ?? {})
            .filter(([, quantity]) => !!quantity)
            .map(([location_id, stocked_quantity]) => ({
              location_id,
              stocked_quantity: transformNullableFormNumber(
                stocked_quantity,
                false
              ),
            })),
        },
      })
      .then(async () => {
        await queryClient.invalidateQueries({
          queryKey: inventoryItemsQueryKeys.lists(),
        })
      })
      .catch((e) => {
        // Since the inventory item is created, we only log the error,
        // but still close the modal to prevent the user from trying to
        // create the same item again.
        toast.error(e.message)
      })
      .finally(() => {
        handleSuccess()
        toast.success(t("inventory.create.successToast"))
      })
  })

  const [status, setStatus] = useState<StepStatus>({
    [Tab.AVAILABILITY]: "not-started",
    [Tab.DETAILS]: "not-started",
  })

  const onTabChange = useCallback(
    async (value: Tab) => {
      const result = await trigger()

      if (!result) {
        return
      }

      setTab(value)
    },
    [trigger]
  )

  const onNext = useCallback(async () => {
    const result = await trigger()

    if (!result) {
      return
    }

    switch (tab) {
      case Tab.DETAILS: {
        setTab(Tab.AVAILABILITY)
        break
      }
      case Tab.AVAILABILITY:
        break
    }
  }, [tab, trigger])

  // Step badges follow the tab and dirty state (set during render).
  const [statusFor, setStatusFor] = useState<{
    tab: Tab
    isDirty: boolean
  } | null>(null)

  if (statusFor?.tab !== tab || statusFor.isDirty !== isDirty) {
    const dirtyChanged = statusFor?.isDirty !== isDirty

    setStatusFor({ tab, isDirty })
    setStatus((prev) => {
      let next = prev

      if (dirtyChanged) {
        next = {
          ...next,
          [Tab.DETAILS]: isDirty ? "in-progress" : "not-started",
        }
      }

      if (tab === Tab.DETAILS && isDirty) {
        next = { ...next, [Tab.DETAILS]: "in-progress" }
      }

      if (tab === Tab.AVAILABILITY) {
        next = {
          ...next,
          [Tab.DETAILS]: "completed",
          [Tab.AVAILABILITY]: "in-progress",
        }
      }

      return next
    })
  }

  return (
    <RouteFocusModal.Form form={form}>
      <ProgressTabs
        value={tab}
        className="h-full"
        onValueChange={(tab) => {
          const next = TabSchema.safeParse(tab)

          if (next.success) {
            onTabChange(next.data)
          }
        }}
      >
        <KeyboundForm
          className="flex h-full flex-col overflow-hidden"
          onSubmit={handleSubmit}
        >
          <RouteFocusModal.Header>
            <ProgressTabs.List className="border-ui-border-base -my-2 ml-2 min-w-0 flex-1 border-l">
              <ProgressTabs.Trigger
                value={Tab.DETAILS}
                status={status[Tab.DETAILS]}
                className="w-full max-w-[200px]"
              >
                <span className="w-full cursor-auto overflow-hidden text-ellipsis whitespace-nowrap">
                  {t("inventory.create.details")}
                </span>
              </ProgressTabs.Trigger>
              <ProgressTabs.Trigger
                value={Tab.AVAILABILITY}
                className="w-full max-w-[200px]"
                status={status[Tab.AVAILABILITY]}
              >
                <span className="w-full overflow-hidden text-ellipsis whitespace-nowrap">
                  {t("inventory.create.availability")}
                </span>
              </ProgressTabs.Trigger>
            </ProgressTabs.List>
          </RouteFocusModal.Header>

          <RouteFocusModal.Body
            className={clx(
              "flex h-full w-full flex-col items-center divide-y overflow-hidden",
              { "mx-auto": tab === Tab.DETAILS }
            )}
          >
            <ProgressTabs.Content
              value={Tab.DETAILS}
              className="h-full w-full overflow-auto px-3"
            >
              <div className="mx-auto flex w-full max-w-[720px] flex-col gap-y-8 px-px py-16">
                <div className="flex flex-col gap-y-8">
                  <Heading>{t("inventory.create.title")}</Heading>
                  <div className="flex flex-col gap-y-6">
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                      <Form.Field
                        control={form.control}
                        name="title"
                        render={({ field }) => {
                          return (
                            <Form.Item>
                              <Form.Label>{t("fields.title")}</Form.Label>
                              <Form.Control>
                                <Input
                                  {...field}
                                  placeholder={t("fields.title")}
                                />
                              </Form.Control>
                              <Form.ErrorMessage />
                            </Form.Item>
                          )
                        }}
                      />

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
                    </div>

                    <Form.Field
                      control={form.control}
                      name="description"
                      render={({ field }) => {
                        return (
                          <Form.Item>
                            <Form.Label optional>
                              {t("products.fields.description.label")}
                            </Form.Label>
                            <Form.Control>
                              <Textarea
                                {...field}
                                placeholder={t("inventory.create.descriptionPlaceholder")}
                              />
                            </Form.Control>
                          </Form.Item>
                        )
                      }}
                    />
                  </div>

                  <SwitchBox
                    control={form.control}
                    name="requires_shipping"
                    label={t("inventory.create.requiresShipping")}
                    description={t("inventory.create.requiresShippingHint")}
                  />
                </div>

                <Divider />

                <div className="flex flex-col gap-y-6">
                  <div className="flex flex-col gap-y-1">
                    <Heading level="h2">
                      {t("inventory.create.attributes")}
                    </Heading>
                    <Text size="small" className="text-ui-fg-subtle">
                      {t("inventory.create.attributesHint")}
                    </Text>
                  </div>

                  <div className="grid grid-cols-1 gap-x-4 gap-y-4 lg:grid-cols-2 lg:gap-y-8">
                    <Form.Field
                      control={form.control}
                      name="width"
                      render={({ field }) => {
                        return (
                          <Form.Item>
                            <Form.Label optional>
                              {t("products.fields.width.label")}
                            </Form.Label>
                            <Form.Control>
                              <Input
                                {...field}
                                type="number"
                                min={0}
                                placeholder="100"
                              />
                            </Form.Control>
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
                            <Form.Label optional>
                              {t("products.fields.length.label")}
                            </Form.Label>
                            <Form.Control>
                              <Input
                                {...field}
                                type="number"
                                min={0}
                                placeholder="100"
                              />
                            </Form.Control>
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
                            <Form.Label optional>
                              {t("products.fields.height.label")}
                            </Form.Label>
                            <Form.Control>
                              <Input
                                {...field}
                                type="number"
                                min={0}
                                placeholder="100"
                              />
                            </Form.Control>
                          </Form.Item>
                        )
                      }}
                    />

                    <Form.Field
                      control={form.control}
                      name="weight"
                      render={({ field }) => {
                        return (
                          <Form.Item>
                            <Form.Label optional>
                              {t("products.fields.weight.label")}
                            </Form.Label>
                            <Form.Control>
                              <Input
                                {...field}
                                type="number"
                                min={0}
                                placeholder="100"
                              />
                            </Form.Control>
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
                            <Form.Label optional>
                              {t("products.fields.mid_code.label")}
                            </Form.Label>
                            <Form.Control>
                              <Input {...field} />
                            </Form.Control>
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
                            <Form.Label optional>
                              {t("products.fields.hs_code.label")}
                            </Form.Label>
                            <Form.Control>
                              <Input {...field} />
                            </Form.Control>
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
                            <Form.Label optional>
                              {t("products.fields.countryOrigin.label")}
                            </Form.Label>
                            <Form.Control>
                              <CountrySelect {...field} />
                            </Form.Control>
                          </Form.Item>
                        )
                      }}
                    />

                    <Form.Field
                      control={form.control}
                      name="material"
                      render={({ field }) => {
                        return (
                          <Form.Item>
                            <Form.Label optional>
                              {t("products.fields.material.label")}
                            </Form.Label>
                            <Form.Control>
                              <Input {...field} />
                            </Form.Control>
                          </Form.Item>
                        )
                      }}
                    />
                  </div>
                </div>
              </div>
            </ProgressTabs.Content>

            <ProgressTabs.Content
              value={Tab.AVAILABILITY}
              className="size-full"
            >
              <InventoryAvailabilityForm form={form} locations={locations} />
            </ProgressTabs.Content>
          </RouteFocusModal.Body>
          <RouteFocusModal.Footer>
            <div className="flex items-center justify-end gap-x-2">
              <RouteFocusModal.Close asChild>
                <Button variant="secondary" size="small">
                  {t("actions.cancel")}
                </Button>
              </RouteFocusModal.Close>
              <Button
                size="small"
                className="whitespace-nowrap"
                isLoading={isLoading || form.formState.isSubmitting}
                onClick={tab !== Tab.AVAILABILITY ? onNext : undefined}
                key={tab === Tab.AVAILABILITY ? "details" : "pricing"}
                type={tab === Tab.AVAILABILITY ? "submit" : "button"}
              >
                {tab === Tab.AVAILABILITY
                  ? t("actions.save")
                  : t("general.next")}
              </Button>
            </div>
          </RouteFocusModal.Footer>
        </KeyboundForm>
      </ProgressTabs>
    </RouteFocusModal.Form>
  )
}
