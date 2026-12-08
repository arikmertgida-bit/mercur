// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import {
  createColumnHelper,
  createTable,
  getCoreRowModel,
} from "@tanstack/react-table"
import type { JsonValue } from "@mercurjs/types"
import type { ReactNode } from "react"
import { FormProvider, useForm } from "react-hook-form"
import { afterEach, describe, expect, it, vi } from "vitest"

import { DataGridFormValues } from "@components/data-grid/types"
import { ShippingOptionPriceCell } from "../shipping-option-price-cell"

type Row = { id: string }

const committed = vi.hoisted(() =>
  vi.fn<(next: JsonValue, prev: JsonValue) => void>(),
)

vi.mock("@components/data-grid/hooks", async () => {
  const { useFormContext } = await import("react-hook-form")
  return {
    useDataGridCell: () => ({
      field: "price",
      control: useFormContext<DataGridFormValues>().control,
      renderProps: {
        container: { isAnchor: false },
        input: {
          ref: { current: null },
          onBlur: () => {},
          onFocus: () => {},
          onChange: committed,
          "data-row": 0,
          "data-col": 0,
          "data-cell-id": "0:0",
          "data-field": "price",
        },
      },
    }),
    useDataGridCellError: () => ({}),
  }
})

vi.mock("@components/data-grid/components/data-grid-cell-container", () => ({
  DataGridCellContainer: ({ children }: { children: ReactNode }): ReactNode =>
    children,
}))

vi.mock(
  "../../../../../../lib/number-input-locale",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("../../../../../../lib/number-input-locale")
    >()),
    useNumberInputLocale: () => ({
      intlConfig: { locale: "tr-TR" },
      decimalSeparator: ",",
      groupSeparator: ".",
    }),
  }),
)

const column = createColumnHelper<Row>().display({ id: "price" })
const table = createTable<Row>({
  data: [{ id: "row_1" }],
  columns: [column],
  getCoreRowModel: getCoreRowModel(),
  state: {},
  onStateChange: () => {},
  renderFallbackValue: null,
})
const context = table.getRowModel().rows[0].getAllCells()[0].getContext()

const Cell = (): ReactNode => {
  const form = useForm<DataGridFormValues>({ defaultValues: { price: "100" } })

  return (
    <FormProvider {...form}>
      <ShippingOptionPriceCell<Row>
        context={context}
        code="try"
        header="TRY"
        type="currency"
      />
    </FormProvider>
  )
}

const type = async (input: HTMLInputElement, value: string): Promise<void> => {
  await act(async () => {
    fireEvent.change(input, { target: { value } })
  })
}

afterEach(() => {
  cleanup()
  committed.mockReset()
})

describe("shipping option price cell typed over a saved amount", () => {
  it("keeps a typed minus sign so -5 is not saved as 5", async () => {
    render(<Cell />)
    const input = screen.getByRole("textbox")
    if (!(input instanceof HTMLInputElement)) throw new Error("no input")

    await type(input, "-")
    expect(input.value).toBe("-")

    await type(input, `${input.value}5`)
    fireEvent.blur(input)

    expect(committed).toHaveBeenLastCalledWith("-5", "100")
  })

  it("keeps a leading decimal separator so ,5 is not saved as 5", async () => {
    render(<Cell />)
    const input = screen.getByRole("textbox")
    if (!(input instanceof HTMLInputElement)) throw new Error("no input")

    await type(input, ",")
    expect(input.value).toBe(",")

    await type(input, `${input.value}5`)
    fireEvent.blur(input)

    expect(committed).not.toHaveBeenLastCalledWith("5", "100")
  })
})
