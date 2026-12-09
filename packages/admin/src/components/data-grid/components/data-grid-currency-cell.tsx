import { CurrencyInput, type CurrencyInputProps } from "react-currency-input-field"
import type { JsonValue } from "@mercurjs/types"
import { Controller, ControllerRenderProps } from "react-hook-form"

import { useState } from "react"
import { useCombinedRefs } from "../../../hooks/use-combined-refs"
import { CurrencyInfo, currencies } from "../../../lib/data/currencies"
import { useDataGridCell, useDataGridCellError } from "../hooks"
import { DataGridCellProps, DataGridFormValues, InputProps } from "../types"
import { toInputValue } from "../utils"
import { DataGridCellContainer } from "./data-grid-cell-container"
import { toCanonicalDecimal, useNumberInputLocale } from "../../../lib/number-input-locale"

export interface DataGridCurrencyCellProps<TData, TValue = JsonValue>
  extends DataGridCellProps<TData, TValue> {
  code: string
}

export const DataGridCurrencyCell = <TData, TValue = JsonValue>({
  context,
  code,
}: DataGridCurrencyCellProps<TData, TValue>) => {
  const { field, control, renderProps } = useDataGridCell({
    context,
  })
  const errorProps = useDataGridCellError({ context })

  const { container, input } = renderProps

  const currency = currencies[code.toUpperCase()]

  return (
    <Controller
      control={control}
      name={field}
      render={({ field }) => {
        return (
          <DataGridCellContainer {...container} {...errorProps}>
            <Inner field={field} inputProps={input} currencyInfo={currency} />
          </DataGridCellContainer>
        )
      }}
    />
  )
}

const Inner = ({
  field,
  inputProps,
  currencyInfo,
}: {
  field: ControllerRenderProps<DataGridFormValues, string>
  inputProps: InputProps
  currencyInfo: CurrencyInfo
}) => {
  const { value, onChange: _, onBlur, ref, ...rest } = field
  const {
    ref: inputRef,
    onBlur: onInputBlur,
    onFocus,
    onChange,
    ...attributes
  } = inputProps

  const numberInput = useNumberInputLocale()

  const decimalDigits = currencyInfo.decimal_digits

  // The component we use is a bit fidly when the value is updated externally
  // so we need to ensure a format that will result in the cell being formatted correctly
  // according to the users locale on the next render.
  const toDisplayValue = (next: JsonValue): string | number => {
    const update = toInputValue(next)

    return isNaN(Number(next)) ? update : toCanonicalDecimal(update, decimalDigits)
  }

  const [localValue, setLocalValue] = useState<string | number>(() =>
    toDisplayValue(value)
  )
  const [synced, setSynced] = useState({ value, decimalDigits })

  if (synced.value !== value || synced.decimalDigits !== decimalDigits) {
    setSynced({ value, decimalDigits })
    setLocalValue(toDisplayValue(value))
  }

  const handleValueChange: CurrencyInputProps["onValueChange"] = (
    value,
    _name,
    _values
  ) => {
    if (!value) {
      setLocalValue("")
      return
    }

    setLocalValue(value)
  }

  const combinedRed = useCombinedRefs(inputRef, ref)

  return (
    <div className="relative flex size-full items-center">
      <span
        className="txt-compact-small text-ui-fg-muted pointer-events-none absolute left-0 w-fit min-w-4"
        aria-hidden
      >
        {currencyInfo.symbol_native}
      </span>
      <CurrencyInput
        {...rest}
        {...attributes}
        ref={combinedRed}
        className="txt-compact-small w-full flex-1 cursor-default appearance-none bg-transparent pl-8 text-right outline-none"
        // Never undefined: the library clears its own text when `value` turns
        // undefined, so a "-" or "," typed over a saved amount vanished.
        value={localValue}
        onValueChange={handleValueChange}
        formatValueOnBlur
        onBlur={() => {
          onBlur()
          onInputBlur()

          onChange(localValue, value)
        }}
        onFocus={onFocus}
        intlConfig={numberInput.intlConfig}
        decimalSeparator={numberInput.decimalSeparator}
        groupSeparator={numberInput.groupSeparator}
        decimalScale={currencyInfo.decimal_digits}
        decimalsLimit={currencyInfo.decimal_digits}
        autoComplete="off"
        tabIndex={-1}
      />
    </div>
  )
}
