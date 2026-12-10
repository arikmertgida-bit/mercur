import {
  AdminExchange,
  AdminOrder,
  AdminOrderPreview,
} from "@medusajs/types"
import { Button, Heading, toast } from "@medusajs/ui"
import { useEffect, useMemo } from "react"
import { useFieldArray, UseFormReturn } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { runInSequence } from "@mercurjs/dashboard-shared"

import { Form } from "../../../../../components/common/form"
import {
  Combobox,
  getSingleComboboxValue,
} from "../../../../../components/inputs/combobox"
import {
  RouteFocusModal,
  StackedFocusModal,
  useStackedModal,
} from "../../../../../components/modals"
import {
  useAddExchangeOutboundItems,
  useAddExchangeOutboundShipping,
  useDeleteExchangeOutboundShipping,
  useRemoveExchangeOutboundItem,
  useUpdateExchangeOutboundItems,
} from "../../../../../hooks/api/exchanges"
import { OutboundShippingPlaceholder } from "../../../common/placeholders"
import { ItemPlaceholder } from "../../../order-create-claim/components/claim-create-form/item-placeholder"
import { AddExchangeOutboundItemsTable } from "../add-exchange-outbound-items-table"
import { ExchangeOutboundItem } from "./exchange-outbound-item"
import { useOrderShippingOptions } from "../../../../../hooks/api/orders"
import { CreateExchangeSchemaType } from "./schema"
import { getFormattedShippingOptionLocationName } from "../../../../../lib/shipping-options"

type ExchangeOutboundSectionProps = {
  order: AdminOrder
  exchange: AdminExchange
  preview: AdminOrderPreview
  form: UseFormReturn<CreateExchangeSchemaType>
}

let itemsToAdd: string[] = []
let itemsToRemove: string[] = []

export const ExchangeOutboundSection = ({
  order,
  preview,
  exchange,
  form,
}: ExchangeOutboundSectionProps) => {
  const { t } = useTranslation()

  const { setIsOpen } = useStackedModal()

  /**
   * HOOKS
   */
  const { shipping_options = [] } = useOrderShippingOptions(order.id)

  // TODO: filter in the API when boolean filter is supported and fulfillment module support partial rule SO filtering
  const outboundShippingOptions = shipping_options.filter(
    (so) =>
      !so.rules?.find((r) => r.attribute === "is_return" && r.value === "true")
  )

  const { mutateAsync: addOutboundShipping } = useAddExchangeOutboundShipping(
    exchange.id,
    order.id
  )

  const { mutateAsync: deleteOutboundShipping } =
    useDeleteExchangeOutboundShipping(exchange.id, order.id)

  const { mutateAsync: addOutboundItem } = useAddExchangeOutboundItems(
    exchange.id,
    order.id
  )

  const { mutate: updateOutboundItem } = useUpdateExchangeOutboundItems(
    exchange.id,
    order.id
  )

  const {
    mutate: removeOutboundItem,
    mutateAsync: removeOutboundItemAsync,
  } = useRemoveExchangeOutboundItem(exchange.id, order.id)

  /**
   * Only consider items that belong to this exchange and is an outbound item
   */
  const previewOutboundItems = useMemo(
    () =>
      preview?.items?.filter(
        (i) =>
          !!i.actions?.find(
            (a) => a.exchange_id === exchange.id && a.action === "ITEM_ADD"
          )
      ),
    [preview.items, exchange.id]
  )

  const {
    fields: outboundItems,
    append,
    remove,
    update,
  } = useFieldArray({
    name: "outbound_items",
    control: form.control,
  })

  const variantOutboundMap = useMemo(
    () => new Map(previewOutboundItems.map((i) => [i.variant_id, i])),
    [previewOutboundItems]
  )

  useEffect(() => {
    const existingItemsMap: Record<string, boolean> = {}

    previewOutboundItems.forEach((i) => {
      const ind = outboundItems.findIndex((field) => field.item_id === i.id)

      existingItemsMap[i.id] = true

      if (ind > -1) {
        if (outboundItems[ind].quantity !== i.detail.quantity) {
          update(ind, {
            ...outboundItems[ind],
            quantity: i.detail.quantity,
          })
        }
      } else {
        append(
          {
            item_id: i.id,
            quantity: i.detail.quantity,
            variant_id: i.variant_id,
          },
          { shouldFocus: false }
        )
      }
    })

    const staleIndexes = outboundItems.flatMap((i, ind) =>
      i.item_id in existingItemsMap ? [] : [ind]
    )

    if (staleIndexes.length) {
      remove(staleIndexes)
    }
  }, [
	previewOutboundItems,
	remove,
	outboundItems,
	update,
	append
])

  const showOutboundItemsPlaceholder = !outboundItems.length

  const onItemsSelected = async () => {
    try {
      if (itemsToAdd.length) {
        await addOutboundItem({
          items: itemsToAdd.map((variant_id) => ({
            variant_id,
            quantity: 1,
          })),
        })
      }

      const removeActionIds = itemsToRemove.flatMap((itemToRemove) => {
        const actionId = previewOutboundItems
          .find((i) => i.variant_id === itemToRemove)
          ?.actions?.find((a) => a.action === "ITEM_ADD")?.id

        return actionId ? [actionId] : []
      })

      await runInSequence(removeActionIds, removeOutboundItemAsync)
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("general.unknownError")
      )
      return
    }

    setIsOpen("outbound-items", false)
  }

  useEffect(() => {
    const outboundShipping = preview.shipping_methods.find(
      (s) =>
        !!s.actions?.find((a) => a.action === "SHIPPING_ADD" && !a.return_id)
    )

    if (outboundShipping) {
      form.setValue("outbound_option_id", outboundShipping.shipping_option_id)
    } else {
      form.setValue("outbound_option_id", "")
    }
  }, [preview.shipping_methods, form])

  const onShippingOptionChange = async (
    selectedOptionId: string | undefined
  ) => {
    const outboundShippingMethods = preview.shipping_methods.filter(
      (s) =>
        !!s.actions?.find((a) => a.action === "SHIPPING_ADD" && !a.return_id)
    )

    const actionIds = outboundShippingMethods.flatMap(
      (outboundShippingMethod) =>
        outboundShippingMethod.actions
          ?.filter((a) => a.action === "SHIPPING_ADD" && !a.return_id)
          .slice(0, 1)
          .map((a) => a.id) ?? []
    )

    try {
      const deletions: ReturnType<typeof deleteOutboundShipping>[] = []
      for (const actionId of actionIds) {
        deletions.push(deleteOutboundShipping(actionId))
      }
      await Promise.all(deletions)

      if (selectedOptionId) {
        await addOutboundShipping({ shipping_option_id: selectedOptionId })
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("general.unknownError")
      )
    }
  }

  return (
    <div>
      <div className="mt-8 flex items-center justify-between">
        <Heading level="h2">{t("orders.returns.outbound")}</Heading>

        <StackedFocusModal id="outbound-items">
          <StackedFocusModal.Trigger asChild>
            <button type="button" className="focus-visible:shadow-borders-focus transition-fg txt-compact-small-plus cursor-pointer text-blue-500 outline-none hover:text-blue-400">
              {t("actions.addItems")}
            </button>
          </StackedFocusModal.Trigger>
          <StackedFocusModal.Content>
            <StackedFocusModal.Header />
            <StackedFocusModal.Title asChild>
              <span className="sr-only">{t("actions.addItems")}</span>
            </StackedFocusModal.Title>

            <AddExchangeOutboundItemsTable
              order={order}
              selectedItems={outboundItems
                .map((i) => i.variant_id)
                .filter((v): v is string => !!v)}
              onSelectionChange={(finalSelection) => {
                const alreadyVariantIds = outboundItems
                  .map((i) => i.variant_id)
                  .filter((v): v is string => !!v)

                itemsToAdd = finalSelection.filter(
                  (variantId) => !alreadyVariantIds.includes(variantId)
                )
                itemsToRemove = alreadyVariantIds.filter(
                  (variantId) => !finalSelection.includes(variantId)
                )
              }}
            />

            <StackedFocusModal.Footer>
              <div className="flex w-full items-center justify-end gap-x-4">
                <div className="flex items-center justify-end gap-x-2">
                  <RouteFocusModal.Close asChild>
                    <Button type="button" variant="secondary" size="small">
                      {t("actions.cancel")}
                    </Button>
                  </RouteFocusModal.Close>
                  <Button
                    key="submit-button"
                    type="submit"
                    variant="primary"
                    size="small"
                    onClick={async () => await onItemsSelected()}
                  >
                    {t("actions.save")}
                  </Button>
                </div>
              </div>
            </StackedFocusModal.Footer>
          </StackedFocusModal.Content>
        </StackedFocusModal>
      </div>

      {showOutboundItemsPlaceholder && <ItemPlaceholder />}

      {outboundItems.map((item, index) => {
        const previewItem = variantOutboundMap.get(item.variant_id ?? null)

        return (
          previewItem && (
            <ExchangeOutboundItem
              key={item.id}
              previewItem={previewItem}
              currencyCode={order.currency_code}
              form={form}
              onRemove={() => {
                const actionId = previewOutboundItems
                  .find((i) => i.id === item.item_id)
                  ?.actions?.find((a) => a.action === "ITEM_ADD")?.id

                if (actionId) {
                  removeOutboundItem(actionId, {
                    onError: (error) => {
                      toast.error(error.message)
                    },
                  })
                }
              }}
              onUpdate={(payload) => {
                const actionId = previewOutboundItems
                  .find((i) => i.id === item.item_id)
                  ?.actions?.find((a) => a.action === "ITEM_ADD")?.id

                if (actionId) {
                  updateOutboundItem(
                    { ...payload, actionId },
                    {
                      onError: (error) => {
                        toast.error(error.message)
                      },
                    }
                  )
                }
              }}
              index={index}
            />
          )
        )
      })}
      {!showOutboundItemsPlaceholder && (
        <div className="mt-8 flex flex-col gap-y-4">
          {/*OUTBOUND SHIPPING*/}
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            <div>
              <Form.Label>{t("orders.exchanges.outboundShipping")}</Form.Label>
              <Form.Hint className="!mt-1">
                {t("orders.exchanges.outboundShippingHint")}
              </Form.Hint>
            </div>

            <Form.Field
              control={form.control}
              name="outbound_option_id"
              render={({ field: { value, onChange, ...field } }) => {
                return (
                  <Form.Item>
                    <Form.Control>
                      <Combobox
                        allowClear
                        noResultsPlaceholder={<OutboundShippingPlaceholder />}
                        value={value ?? undefined}
                        onChange={(next) => {
                          const val = getSingleComboboxValue(next)
                          onChange(val)
                          onShippingOptionChange(val)
                        }}
                        {...field}
                        options={outboundShippingOptions.map((so) => ({
                          label: `${so.name} (${getFormattedShippingOptionLocationName(so)})`,
                          value: so.id,
                        }))}
                        disabled={!outboundShippingOptions.length}
                      />
                    </Form.Control>
                  </Form.Item>
                )
              }}
            />
          </div>
        </div>
      )}

    </div>
  )
}
