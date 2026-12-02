import { ProductAttributeDTO } from "@mercurjs/types"
import { Badge, Button, Checkbox } from "@medusajs/ui"
import { keepPreviousData } from "@tanstack/react-query"
import {
  createColumnHelper,
  OnChangeFn,
  RowSelectionState,
} from "@tanstack/react-table"
import { useMemo, useState } from "react"
import { UseFieldArrayReplace } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { isForbidden, SectionNoAccess } from "@mercurjs/dashboard-shared"

import { StackedFocusModal, useStackedModal } from "@components/modals"
import { _DataTable, Filter } from "@components/table/data-table"
import { useTabbedForm } from "@components/tabbed-form/tabbed-form"
import { useProductAttributes } from "@hooks/api"
import { useAttributeTableQuery } from "@hooks/table/query/use-attribute-table-query"
import { useDataTable } from "@hooks/use-data-table"

import { ProductCreateSchemaType } from "../../types"

export const ADD_ATTRIBUTES_MODAL_ID = "add-attributes"
const PAGE_SIZE = 20
const MAX_VISIBLE_VALUES = 2

const ATTRIBUTE_TYPE_LABELS: Record<string, string> = {
  single_select: "attributes.type.select",
  multi_select: "attributes.type.multivalue",
  unit: "attributes.type.unit",
  toggle: "attributes.type.toggle",
  text: "attributes.type.text_area",
}

type SelectedAttribute = {
  id: string
  name: string
  values: string[]
  is_variant_axis: boolean
  // Sourced once, right where each entry is known to be required or not
  // (the existing form value, or the row being (de)selected) — never
  // re-derived later from this modal's own paginated/filtered attribute
  // query, which may not have the required attributes loaded on its
  // current page and would silently mislabel them as optional.
  is_required: boolean
  type: string
  available_values: { id: string; name: string }[]
}

type ProductCreateAddAttributesModalProps = {
  // Deliberately the parent tab's own `useFieldArray` mutator, not a second
  // `useFieldArray({ name: "attributes" })` call from this component.
  // react-hook-form only re-renders a field array's own `fields` (and, in
  // turn, any `useWatch`/`form.watch` subscriber) via the effect that runs
  // in the SAME hook instance that called `replace` — a second, independent
  // instance here would queue that notification for the next render, and
  // this modal unmounts (on save) before that render happens, so the newly
  // added attribute silently never appeared. Sharing the one instance that
  // stays mounted for the whole tab's lifetime removes the race entirely.
  replace: UseFieldArrayReplace<ProductCreateSchemaType, "attributes">
}

export const ProductCreateAddAttributesModal = ({
  replace,
}: ProductCreateAddAttributesModalProps) => {
  const form = useTabbedForm<ProductCreateSchemaType>()
  const { t } = useTranslation()
  const { getValues } = form
  const { setIsOpen, getIsOpen } = useStackedModal()

  const [rowSelection, setRowSelection] = useState<RowSelectionState>({})
  const [selected, setSelected] = useState<SelectedAttribute[]>([])

  const categoryId = form.watch("category_id")

  const { searchParams, raw } = useAttributeTableQuery({
    pageSize: PAGE_SIZE,
    prefix: ADD_ATTRIBUTES_MODAL_ID,
  })
  const attributesQuery = useMemo(
    () => ({ ...searchParams, category_id: categoryId || undefined }),
    [searchParams, categoryId]
  )
  const { product_attributes, count, isLoading, isError, error } =
    useProductAttributes(attributesQuery, {
      placeholderData: keepPreviousData,
    })

  const open = getIsOpen(ADD_ATTRIBUTES_MODAL_ID)

  // Seed the modal from the form when it opens or the attribute page changes
  // (set during render; both keys are stable between renders).
  const [seededFor, setSeededFor] = useState<{
    open: boolean
    attributes: typeof product_attributes
  }>({ open: false, attributes: undefined })

  if (seededFor.open !== open || seededFor.attributes !== product_attributes) {
    setSeededFor({ open, attributes: product_attributes })

    if (open) {

      const attributes = getValues("attributes") ?? []
      const existing = attributes.filter((a) => a.attribute_id)

      const selection: RowSelectionState = {}
      const entries: SelectedAttribute[] = []

      for (const a of existing) {
        if (a.attribute_id) {
          selection[a.attribute_id] = true
          const apiAttr = product_attributes?.find(
            (pa: ProductAttributeDTO) => pa.id === a.attribute_id
          )
          entries.push({
            id: a.attribute_id,
            name: a.title,
            values: Array.isArray(a.values)
              ? a.values
              : a.values
                ? [a.values]
                : [],
            is_variant_axis: a.use_for_variants,
            is_required: a.is_required ?? false,
            type: a.type ?? apiAttr?.type ?? "",
            available_values:
              a.available_values ??
              apiAttr?.values?.map((v: { id: string; name: string }) => ({
                id: v.id,
                name: v.name,
              })) ??
              [],
          })
        }
      }

      if (product_attributes) {
        for (const attr of product_attributes) {
          if (attr.is_required && !selection[attr.id]) {
            selection[attr.id] = true
            entries.push({
              id: attr.id,
              name: attr.name,
              values: [],
              is_variant_axis: attr.is_variant_axis,
              is_required: true,
              type: attr.type,
              available_values:
                attr.values?.map((v) => ({ id: v.id, name: v.name })) ?? [],
            })
          }
        }
      }

      setRowSelection(selection)
      setSelected(entries)
    }
  }

  const updater: OnChangeFn<RowSelectionState> = (fn) => {
    const next = typeof fn === "function" ? fn(rowSelection) : fn

    // Required attributes can never be deselected.
    if (product_attributes) {
      for (const attr of product_attributes) {
        if (attr.is_required) {
          next[attr.id] = true
        }
      }
    }

    const addedIds = new Set(
      Object.keys(next).filter((id) => next[id] && !rowSelection[id])
    )

    const addedAttributes: SelectedAttribute[] =
      addedIds.size > 0
        ? (product_attributes
            ?.filter((attr: ProductAttributeDTO) => addedIds.has(attr.id))
            .map((attr: ProductAttributeDTO) => ({
              id: attr.id,
              name: attr.name,
              values: [],
              is_variant_axis: attr.is_variant_axis,
              is_required: attr.is_required,
              type: attr.type,
              available_values:
                attr.values?.map((v) => ({ id: v.id, name: v.name })) ?? [],
            })) ?? [])
        : []

    setSelected((prev) => {
      const kept = prev.filter((a) => next[a.id])
      return Array.from(new Set([...kept, ...addedAttributes]))
    })
    setRowSelection(next)
  }

  const handleAdd = () => {
    const currentAttributes = getValues("attributes") ?? []
    const customAttributes = currentAttributes.filter((a) => a.is_custom)

    const selectedAttributes = selected.map((a) => ({
      attribute_id: a.id,
      title: a.name,
      values: a.values,
      is_custom: false,
      is_required: a.is_required,
      use_for_variants: a.is_variant_axis,
      type: a.type,
      available_values: a.available_values,
    }))

    replace([...selectedAttributes, ...customAttributes])
    setIsOpen(ADD_ATTRIBUTES_MODAL_ID, false)
  }

  const filters = useAttributeModalFilters()
  const columns = useColumns()

  const { table } = useDataTable({
    data: product_attributes ?? [],
    columns,
    count,
    getRowId: (row) => row.id,
    pageSize: PAGE_SIZE,
    enablePagination: true,
    enableRowSelection: (row) => !row.original.is_required,
    rowSelection: { state: rowSelection, updater },
    prefix: ADD_ATTRIBUTES_MODAL_ID,
  })

  if (isError) {
    if (isForbidden(error)) {
      return (
        <StackedFocusModal.Content className="flex flex-col overflow-hidden">
          <StackedFocusModal.Header />
          <StackedFocusModal.Title asChild>
            <span className="sr-only">{t("products.create.attributes.header")}</span>
          </StackedFocusModal.Title>
          <StackedFocusModal.Body>
            <SectionNoAccess />
          </StackedFocusModal.Body>
        </StackedFocusModal.Content>
      )
    }
    throw error
  }

  return (
    <StackedFocusModal.Content className="flex flex-col overflow-hidden">
      <StackedFocusModal.Header />
      <StackedFocusModal.Title asChild>
        <span className="sr-only">{t("products.create.attributes.header")}</span>
      </StackedFocusModal.Title>
      <StackedFocusModal.Body className="flex size-full flex-col overflow-hidden">
        <_DataTable
          table={table}
          columns={columns}
          count={count}
          pageSize={PAGE_SIZE}
          isLoading={isLoading}
          filters={filters}
          orderBy={[
            { key: "name", label: t("attributes.fields.name") },
            { key: "created_at", label: t("fields.createdAt") },
            { key: "updated_at", label: t("fields.updatedAt") },
          ]}
          queryObject={raw}
          prefix={ADD_ATTRIBUTES_MODAL_ID}
          layout="fill"
          pagination
          search
          noRecords={{
            title: t("products.create.attributes.noAttributesTitle"),
            message: t("products.create.attributes.noAttributesDescription"),
          }}
        />
      </StackedFocusModal.Body>
      <StackedFocusModal.Footer>
        <div className="flex items-center justify-end gap-x-2">
          <StackedFocusModal.Close asChild>
            <Button size="small" variant="secondary" type="button">
              {t("actions.cancel")}
            </Button>
          </StackedFocusModal.Close>
          <Button size="small" onClick={handleAdd} type="button">
            {t("actions.save")}
          </Button>
        </div>
      </StackedFocusModal.Footer>
    </StackedFocusModal.Content>
  )
}

const useAttributeModalFilters = (): Filter[] => {
  const { t } = useTranslation()

  return useMemo<Filter[]>(
    () => [
      {
        key: "is_filterable",
        label: t("attributes.fields.filterable"),
        type: "select",
        options: [
          { label: t("filters.radio.yes"), value: "true" },
          { label: t("filters.radio.no"), value: "false" },
        ],
      },
      { key: "created_at", label: t("fields.createdAt"), type: "date" },
      { key: "updated_at", label: t("fields.updatedAt"), type: "date" },
    ],
    [t]
  )
}

const columnHelper = createColumnHelper<ProductAttributeDTO>()

const useColumns = () => {
  const { t } = useTranslation()

  return useMemo(
    () => [
      columnHelper.display({
        id: "select",
        header: ({ table }) => (
          <Checkbox
            checked={
              table.getIsSomePageRowsSelected()
                ? "indeterminate"
                : table.getIsAllPageRowsSelected()
            }
            onCheckedChange={(value) =>
              table.toggleAllPageRowsSelected(!!value)
            }
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            checked={row.getIsSelected()}
            disabled={!row.getCanSelect()}
            onCheckedChange={(value) => row.toggleSelected(!!value)}
            onClick={(e) => e.stopPropagation()}
          />
        ),
      }),
      columnHelper.accessor("name", {
        header: t("attributes.fields.productAttribute"),
      }),
      columnHelper.accessor("handle", {
        header: t("attributes.fields.handle"),
        cell: (info) => {
          const handle = info.getValue()
          return handle ? <span dir="ltr">{`/${handle}`}</span> : "-"
        },
      }),
      columnHelper.accessor("is_required", {
        header: t("attributes.fields.required"),
        cell: (info) =>
          info.getValue() ? t("filters.radio.yes") : t("filters.radio.no"),
      }),
      columnHelper.accessor("type", {
        header: t("attributes.fields.type"),
        cell: (info) => {
          const type = info.getValue()
          const labelKey = ATTRIBUTE_TYPE_LABELS[type]
          return labelKey ? t(labelKey) : type
        },
      }),
      columnHelper.accessor("is_variant_axis", {
        header: t("attributes.fields.variantAxis"),
        cell: (info) =>
          info.getValue() ? t("filters.radio.yes") : t("filters.radio.no"),
      }),
      columnHelper.display({
        id: "values",
        header: t("attributes.fields.values"),
        cell: ({ row }) => {
          const values =
            row.original.type === "toggle" ? [] : row.original.values ?? []
          if (!values.length) {
            return <span className="text-ui-fg-muted">-</span>
          }
          const visible = values.slice(0, MAX_VISIBLE_VALUES)
          const remaining = values.length - MAX_VISIBLE_VALUES
          return (
            <div className="flex items-center gap-x-1">
              {visible.map((v) => (
                <Badge key={v.id} size="2xsmall" color="grey">
                  {v.name}
                </Badge>
              ))}
              {remaining > 0 && (
                <Badge size="2xsmall" color="grey">
                  +{remaining}
                </Badge>
              )}
            </div>
          )
        },
      }),
    ],
    [t]
  )
}
