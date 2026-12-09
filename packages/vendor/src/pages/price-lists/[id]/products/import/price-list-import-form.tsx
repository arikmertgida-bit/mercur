import { ArrowDownTray } from "@medusajs/icons"
import {
  RTL_TABLE_CLASSNAME,
} from "@mercurjs/dashboard-shared"
import type { HttpTypes } from "@mercurjs/types"
import {
  PRICE_LIST_IMPORT_MAX_ROWS,
  PriceListImportRowStatus,
} from "@mercurjs/types/price-list"
import {
  Button,
  Heading,
  Hint,
  StatusBadge,
  Table,
  Text,
  toast,
} from "@medusajs/ui"
import { ReactElement, useState } from "react"
import { useTranslation } from "react-i18next"

import { FileUpload, type FileType } from "@components/common/file-upload"
import { RouteDrawer, useRouteModal } from "@components/modals"
import { useImportPriceListPrices } from "@hooks/api/price-lists"
import { useStore } from "@hooks/api/store"
import { toIntlLocale } from "../../../../../i18n/languages"
import { openDiscountReferencePrompt } from "../../../../../lib/discount-reference-bridge"

import {
  buildPriceListCsvTemplate,
  csvDelimiterForLocale,
  parsePriceListCsv,
  type PriceListCsvResult,
  type PriceListCsvRow,
} from "../../../common/price-list-csv"
import { buildPriceListTemplateRows } from "./build-template-rows"
import { loadTemplateData } from "./load-template-data"

type PriceListImportFormProps = {
  priceListId: string
}

type Preview = {
  rows: PriceListCsvRow[]
  skipped: number
  result: HttpTypes.VendorPriceListImportResponse
}

type FailedCsv = Exclude<PriceListCsvResult, { ok: true }>

const CSV_EXTENSION = ".csv"
const MAX_FILE_MEGABYTES = 2

const STATUS_COLOR: Record<
  PriceListImportRowStatus,
  "green" | "blue" | "grey" | "red"
> = {
  [PriceListImportRowStatus.CREATE]: "green",
  [PriceListImportRowStatus.UPDATE]: "blue",
  [PriceListImportRowStatus.UNCHANGED]: "grey",
  [PriceListImportRowStatus.ERROR]: "red",
}

const downloadCsv = (content: string, fileName: string): void => {
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv" }))
  const link = document.createElement("a")
  link.href = url
  link.download = fileName
  link.click()
  URL.revokeObjectURL(url)
}

export const PriceListImportForm = ({
  priceListId,
}: PriceListImportFormProps): ReactElement => {
  const { t, i18n } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const locale = toIntlLocale(i18n.language)

  const [preview, setPreview] = useState<Preview | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [isPreparingTemplate, setIsPreparingTemplate] = useState(false)

  const { store } = useStore({ fields: "+supported_currencies" })
  const currencyCodes =
    store?.supported_currencies?.map((currency) => currency.currency_code) ?? []

  const { mutateAsync, isPending } = useImportPriceListPrices(priceListId)

  const fileErrorText = (result: FailedCsv): string => {
    switch (result.error) {
      case "missing_columns":
        return t("priceLists.products.import.fileErrors.missing_columns", {
          columns: result.columns.join(", "),
        })
      case "broken_quote":
        return t("priceLists.products.import.fileErrors.broken_quote", {
          row: result.row,
        })
      case "too_many_rows":
        return t("priceLists.products.import.fileErrors.too_many_rows", {
          max: PRICE_LIST_IMPORT_MAX_ROWS,
        })
      case "file_too_large":
        return t("priceLists.products.import.fileErrors.file_too_large", {
          size: MAX_FILE_MEGABYTES,
        })
      case "empty_file":
        return t("priceLists.products.import.fileErrors.empty_file")
      case "no_rows":
        return t("priceLists.products.import.fileErrors.no_rows")
    }
  }

  const handleDownloadTemplate = async (): Promise<void> => {
    setIsPreparingTemplate(true)
    try {
      const { products, listPrices } = await loadTemplateData(priceListId)
      const rows = buildPriceListTemplateRows({
        products,
        listPrices,
        currencyCodes,
      })
      downloadCsv(
        buildPriceListCsvTemplate(rows, csvDelimiterForLocale(locale)),
        `price-list-${priceListId}.csv`
      )
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("general.unknownError"))
    } finally {
      setIsPreparingTemplate(false)
    }
  }

  const handleFile = async (files: FileType[]): Promise<void> => {
    const file = files[0]?.file
    setPreview(null)
    setFileError(null)
    if (!file) {
      return
    }
    if (!file.name.toLowerCase().endsWith(CSV_EXTENSION)) {
      setFileError(t("priceLists.products.import.fileErrors.not_csv"))
      return
    }

    try {
      const parsed = parsePriceListCsv(new Uint8Array(await file.arrayBuffer()))
      if (!parsed.ok) {
        setFileError(fileErrorText(parsed))
        return
      }
      const result = await mutateAsync({ rows: parsed.rows, dry_run: true })
      setPreview({ rows: parsed.rows, skipped: parsed.skipped, result })
    } catch (e) {
      setFileError(e instanceof Error ? e.message : t("general.unknownError"))
    }
  }

  const handleSave = async (): Promise<void> => {
    if (!preview) {
      return
    }
    try {
      const { summary } = await mutateAsync({
        rows: preview.rows,
        dry_run: false,
      })
      toast.success(
        t("priceLists.products.import.successToast", {
          create: summary.create,
          update: summary.update,
        })
      )
      handleSuccess()
    } catch (e) {
      if (e instanceof Error && openDiscountReferencePrompt(e)) {
        return
      }
      toast.error(e instanceof Error ? e.message : t("general.unknownError"))
    }
  }

  const summary = preview?.result.summary
  const hasErrors = !!summary && summary.error > 0
  const hasChanges = !!summary && summary.create + summary.update > 0
  const canSave = !!preview && !hasErrors && hasChanges

  const sentRow = (row: number): PriceListCsvRow | undefined =>
    preview?.rows.find((sent) => sent.row === row)

  const formatAmount = (amount: number | undefined): string =>
    amount === undefined
      ? "-"
      : new Intl.NumberFormat(locale, { minimumFractionDigits: 2 }).format(
          amount
        )

  return (
    <>
      <RouteDrawer.Body className="flex flex-col gap-y-8 overflow-y-auto">
        <div className="flex flex-col gap-y-2">
          <Heading level="h2">
            {t("priceLists.products.import.template.title")}
          </Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {t("priceLists.products.import.template.hint")}
          </Text>
          <div>
            <Button
              type="button"
              size="small"
              variant="secondary"
              onClick={handleDownloadTemplate}
              isLoading={isPreparingTemplate}
              disabled={!store}
              data-testid="price-list-import-download-template"
            >
              <ArrowDownTray />
              {t("priceLists.products.import.template.download")}
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-y-2" data-testid="price-list-import-upload">
          <Heading level="h2">
            {t("priceLists.products.import.upload.title")}
          </Heading>
          <FileUpload
            label={t("priceLists.products.import.upload.label")}
            hint={t("priceLists.products.import.upload.hint", {
              rows: PRICE_LIST_IMPORT_MAX_ROWS,
              size: MAX_FILE_MEGABYTES,
            })}
            multiple={false}
            hasError={!!fileError}
            formats={[CSV_EXTENSION, "text/csv"]}
            onUploaded={handleFile}
          />
          {isPending && !preview && (
            <Text size="small" className="text-ui-fg-subtle" asChild>
              <output>{t("priceLists.products.import.upload.checking")}</output>
            </Text>
          )}
          {fileError && (
            <Hint variant="error" data-testid="price-list-import-file-error">
              {fileError}
            </Hint>
          )}
        </div>

        {preview && summary && (
          <div
            className="flex flex-col gap-y-4"
            data-testid="price-list-import-preview"
          >
            <Heading level="h2">
              {t("priceLists.products.import.preview.title")}
            </Heading>
            <dl
              className="grid grid-cols-2 gap-2 md:grid-cols-3"
              data-testid="price-list-import-summary"
            >
              {(
                [
                  ["create", summary.create],
                  ["update", summary.update],
                  ["unchanged", summary.unchanged],
                  ["error", summary.error],
                  ["skipped", preview.skipped],
                ] as const
              ).map(([key, count]) => (
                <div
                  key={key}
                  className="bg-ui-bg-component shadow-elevation-card-rest flex flex-col rounded-lg p-3"
                  data-testid={`price-list-import-summary-${key}`}
                >
                  <dt>
                    <Text size="small" className="text-ui-fg-subtle">
                      {key === "skipped"
                        ? t("priceLists.products.import.summary.skipped")
                        : t(`priceLists.products.import.status.${key}`)}
                    </Text>
                  </dt>
                  <dd>
                    <Text weight="plus">{count}</Text>
                  </dd>
                </div>
              ))}
            </dl>
            <div className="overflow-x-auto">
              <Table className={RTL_TABLE_CLASSNAME}>
                <Table.Header>
                  <Table.Row>
                    <Table.HeaderCell>
                      {t("priceLists.products.import.preview.row")}
                    </Table.HeaderCell>
                    <Table.HeaderCell>{t("fields.sku")}</Table.HeaderCell>
                    <Table.HeaderCell>{t("fields.currency")}</Table.HeaderCell>
                    <Table.HeaderCell>
                      {t("priceLists.products.import.preview.newPrice")}
                    </Table.HeaderCell>
                    <Table.HeaderCell>
                      {t("priceLists.products.import.preview.currentPrice")}
                    </Table.HeaderCell>
                    <Table.HeaderCell>
                      {t("priceLists.products.import.preview.status")}
                    </Table.HeaderCell>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {preview.result.rows.map((result) => {
                    const sent = sentRow(result.row)
                    return (
                      <Table.Row
                        key={result.row}
                        data-testid={`price-list-import-row-${result.row}`}
                      >
                        <Table.Cell>{result.row}</Table.Cell>
                        <Table.Cell>{result.sku ?? sent?.sku ?? "-"}</Table.Cell>
                        <Table.Cell className="uppercase">
                          {sent?.currency_code || "-"}
                        </Table.Cell>
                        <Table.Cell>{sent ? String(sent.amount) : "-"}</Table.Cell>
                        <Table.Cell>{formatAmount(result.current_amount)}</Table.Cell>
                        <Table.Cell>
                          <div className="flex flex-col gap-y-1 py-1">
                            <StatusBadge
                              color={STATUS_COLOR[result.status]}
                              className="w-fit"
                            >
                              {t(
                                `priceLists.products.import.status.${result.status}`
                              )}
                            </StatusBadge>
                            {result.code && (
                              <Text size="xsmall" className="text-ui-fg-error">
                                {t(
                                  `priceLists.products.import.rowErrors.${result.code}`
                                )}
                              </Text>
                            )}
                          </div>
                        </Table.Cell>
                      </Table.Row>
                    )
                  })}
                </Table.Body>
              </Table>
            </div>
          </div>
        )}
      </RouteDrawer.Body>
      <RouteDrawer.Footer>
        <div className="flex flex-col items-end gap-y-2">
          {preview && !canSave && (
            <Hint data-testid="price-list-import-save-hint">
              {hasErrors
                ? t("priceLists.products.import.fixErrors")
                : t("priceLists.products.import.nothingToSave")}
            </Hint>
          )}
          <div className="flex items-center gap-x-2">
            <RouteDrawer.Close asChild>
              <Button size="small" variant="secondary">
                {t("actions.cancel")}
              </Button>
            </RouteDrawer.Close>
            <Button
              size="small"
              type="button"
              onClick={handleSave}
              disabled={!canSave}
              isLoading={isPending && !!preview}
              data-testid="price-list-import-save"
            >
              {t("actions.save")}
            </Button>
          </div>
        </div>
      </RouteDrawer.Footer>
    </>
  )
}
