// @vitest-environment jsdom
import { ClientError } from "@mercurjs/client"
import type { HttpTypes } from "@mercurjs/types"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { DiscountReferencePromptMount } from "../../../../../../components/common/discount-reference-prompt"
import { PriceListImportForm } from "../price-list-import-form"

type ImportPayload = {
  rows: { row: number }[]
  dry_run: boolean
}

const { mutateAsync, handleSuccess, toastSuccess, toastError } = vi.hoisted(() => ({
  mutateAsync: vi.fn<
    (payload: ImportPayload) => Promise<HttpTypes.VendorPriceListImportResponse>
  >(),
  handleSuccess: vi.fn<() => void>(),
  toastSuccess: vi.fn<(message: string) => void>(),
  toastError: vi.fn<(message: string) => void>(),
}))
const uploadedFile = vi.hoisted((): { current: File | null } => ({ current: null }))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>): string =>
      params ? `${key} ${JSON.stringify(params)}` : key,
    i18n: { language: "tr" },
  }),
}))

vi.mock("@hooks/api/price-lists", () => ({
  useImportPriceListPrices: () => ({ mutateAsync, isPending: false }),
}))

vi.mock("@hooks/api/store", () => ({
  useStore: () => ({
    store: { supported_currencies: [{ currency_code: "try" }] },
  }),
}))

vi.mock("@components/modals", () => {
  const Slot = ({ children }: { children?: ReactNode }): ReactNode => children
  return {
    RouteDrawer: { Body: Slot, Footer: Slot, Close: Slot },
    useRouteModal: () => ({ handleSuccess }),
  }
})

vi.mock("@components/common/file-upload", () => ({
  FileUpload: ({
    onUploaded,
  }: {
    onUploaded: (files: { id: string; url: string; file: File }[]) => void
  }): ReactNode => (
    <button
      type="button"
      onClick={() =>
        uploadedFile.current &&
        onUploaded([{ id: "1", url: "", file: uploadedFile.current }])
      }
    >
      upload
    </button>
  ),
}))

vi.mock("@medusajs/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@medusajs/ui")>()
  return {
    ...actual,
    toast: { success: toastSuccess, error: toastError },
  }
})

const HEADER = "sku;variant_id;product;variant;currency_code;regular_price;list_price;min_quantity;max_quantity"

// jsdom has no Blob.arrayBuffer; the browser does.
const fileOf = (text: string, name: string): File => {
  const bytes = new TextEncoder().encode(text)
  const file = new File([bytes], name, { type: "text/csv" })
  Object.defineProperty(file, "arrayBuffer", {
    value: (): Promise<ArrayBuffer> => Promise.resolve(bytes.buffer),
  })
  return file
}

const csvFile = (lines: string[], name = "prices.csv"): File =>
  fileOf([HEADER, ...lines].join("\r\n"), name)

const summaryOf = (
  rows: HttpTypes.VendorPriceListImportRowResult[]
): HttpTypes.VendorPriceListImportResponse["summary"] => ({
  total: rows.length,
  create: rows.filter((r) => r.status === "create").length,
  update: rows.filter((r) => r.status === "update").length,
  unchanged: rows.filter((r) => r.status === "unchanged").length,
  error: rows.filter((r) => r.status === "error").length,
})

const answer = (rows: HttpTypes.VendorPriceListImportRowResult[]): void => {
  mutateAsync.mockResolvedValue({ rows, summary: summaryOf(rows) })
}

const upload = async (file: File): Promise<void> => {
  uploadedFile.current = file
  fireEvent.click(screen.getByText("upload"))
}

const saveButton = (): HTMLButtonElement => {
  const button = screen.getByTestId("price-list-import-save")
  if (!(button instanceof HTMLButtonElement)) {
    throw new Error("save is not a button")
  }
  return button
}

describe("PriceListImportForm", () => {
  beforeEach(() => {
    mutateAsync.mockReset()
    handleSuccess.mockReset()
    toastSuccess.mockReset()
    toastError.mockReset()
  })
  afterEach(cleanup)

  it("refuses a file that is not a .csv", async () => {
    render(<PriceListImportForm priceListId="plist_1" />)
    await upload(csvFile(["ZY-1;;;;try;;250;;"], "prices.xlsx"))

    expect(
      (await screen.findByTestId("price-list-import-file-error")).textContent
    ).toBe("priceLists.products.import.fileErrors.not_csv")
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  it("translates a file error from the parser", async () => {
    render(<PriceListImportForm priceListId="plist_1" />)
    await upload(fileOf("sku;list_price\r\nZY-1;250", "prices.csv"))

    const error = await screen.findByTestId("price-list-import-file-error")
    expect(error.textContent).toContain(
      "priceLists.products.import.fileErrors.missing_columns"
    )
    expect(error.textContent).toContain("currency_code")
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  it("previews with a dry run and keeps Save closed while a row has an error", async () => {
    answer([
      { row: 2, status: "update", variant_id: "variant_1", sku: "ZY-1", current_amount: 250 },
      { row: 3, status: "error", code: "variant_not_found" },
    ])
    render(<PriceListImportForm priceListId="plist_1" />)
    await upload(csvFile(["ZY-1;;;;try;;240;;", "YOK-1;;;;try;;10;;"]))

    await screen.findByTestId("price-list-import-preview")
    expect(mutateAsync).toHaveBeenCalledWith({
      rows: expect.arrayContaining([expect.objectContaining({ row: 2 })]),
      dry_run: true,
    })
    expect(screen.getByTestId("price-list-import-row-3").textContent).toContain(
      "priceLists.products.import.rowErrors.variant_not_found"
    )
    expect(screen.getByTestId("price-list-import-row-2").textContent).toContain(
      "priceLists.products.import.status.update"
    )
    expect(saveButton().disabled).toBe(true)
    expect(screen.getByTestId("price-list-import-save-hint").textContent).toBe(
      "priceLists.products.import.fixErrors"
    )
  })

  it("counts the rows left without a list price", async () => {
    answer([{ row: 2, status: "create", variant_id: "variant_1", sku: "ZY-1" }])
    render(<PriceListImportForm priceListId="plist_1" />)
    await upload(csvFile(["ZY-1;;;;try;;240;;", "ZY-2;;;;try;;;;"]))

    expect(
      (await screen.findByTestId("price-list-import-summary-skipped")).textContent
    ).toContain("1")
  })

  it("keeps Save closed when nothing would change", async () => {
    answer([{ row: 2, status: "unchanged", variant_id: "variant_1", sku: "ZY-1", current_amount: 240 }])
    render(<PriceListImportForm priceListId="plist_1" />)
    await upload(csvFile(["ZY-1;;;;try;;240;;"]))

    await screen.findByTestId("price-list-import-preview")
    expect(saveButton().disabled).toBe(true)
    expect(screen.getByTestId("price-list-import-save-hint").textContent).toBe(
      "priceLists.products.import.nothingToSave"
    )
  })

  it("saves the previewed rows and closes the drawer", async () => {
    answer([{ row: 2, status: "create", variant_id: "variant_1", sku: "ZY-1" }])
    render(<PriceListImportForm priceListId="plist_1" />)
    await upload(csvFile(["ZY-1;;;;try;;240;;"]))

    await screen.findByTestId("price-list-import-preview")
    expect(saveButton().disabled).toBe(false)
    fireEvent.click(saveButton())

    await waitFor(() => expect(handleSuccess).toHaveBeenCalled())
    expect(mutateAsync).toHaveBeenLastCalledWith({
      rows: [expect.objectContaining({ row: 2, sku: "ZY-1", amount: 240 })],
      dry_run: false,
    })
    expect(toastSuccess).toHaveBeenCalledWith(
      'priceLists.products.import.successToast {"create":1,"update":0}'
    )
  })

  it("explains a refused discount in the reference-price dialog instead of a toast, and keeps the drawer open", async () => {
    const serverMessage =
      "Bu indirim henüz kaydedilemez.\nDeneme Ürünü: eksik gün 8, en erken başlangıç 18 Aralık 2026"
    answer([{ row: 2, status: "update", variant_id: "variant_1", sku: "ZY-1", current_amount: 250 }])
    render(
      <>
        <PriceListImportForm priceListId="plist_1" />
        <DiscountReferencePromptMount />
      </>
    )
    await upload(csvFile(["ZY-1;;;;try;;240;;"]))
    await screen.findByTestId("price-list-import-preview")

    mutateAsync.mockRejectedValueOnce(
      new ClientError(serverMessage, "Bad Request", 400, "discount_reference_history_incomplete")
    )
    fireEvent.click(saveButton())

    expect(
      (await screen.findByTestId("discount-reference-prompt-message")).textContent
    ).toBe(serverMessage)
    expect(toastError).not.toHaveBeenCalled()
    expect(handleSuccess).not.toHaveBeenCalled()
  })

  it("keeps the toast for any other refusal", async () => {
    answer([{ row: 2, status: "update", variant_id: "variant_1", sku: "ZY-1", current_amount: 250 }])
    render(
      <>
        <PriceListImportForm priceListId="plist_1" />
        <DiscountReferencePromptMount />
      </>
    )
    await upload(csvFile(["ZY-1;;;;try;;240;;"]))
    await screen.findByTestId("price-list-import-preview")

    mutateAsync.mockRejectedValueOnce(
      new ClientError("Currency not supported", "Bad Request", 400, "invalid_data")
    )
    fireEvent.click(saveButton())

    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Currency not supported"))
    expect(screen.queryByTestId("discount-reference-prompt")).toBeNull()
    expect(handleSuccess).not.toHaveBeenCalled()
  })
})
