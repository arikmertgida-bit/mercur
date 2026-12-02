// @vitest-environment jsdom
import { Table } from "@tanstack/react-table"
import { cleanup, render, screen } from "@testing-library/react"
import { ReactNode } from "react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

import { PriceListCustomerGroupRuleForm } from "../price-list-customer-group-rule-form"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string): string => key }),
}))

// The route answers with the groups themselves, not with link rows.
vi.mock("@hooks/api/customer-groups", () => ({
  useCustomerGroups: () => ({
    customer_groups: [
      { id: "cusgroup_1", name: "VIP" },
      { id: "cusgroup_2", name: "Toptan" },
    ],
    count: 2,
    isLoading: false,
    isError: false,
  }),
}))

vi.mock("@hooks/table/filters/use-customer-group-table-filters", () => ({
  useCustomerGroupTableFilters: () => [],
}))

type Group = { id: string; name: string }

vi.mock("@components/table/data-table", () => ({
  _DataTable: ({ table }: { table: Table<Group> }): ReactNode => (
    <ul>
      {table.getRowModel().rows.map((row) => (
        <li key={row.id}>{row.original.name}</li>
      ))}
    </ul>
  ),
}))

vi.mock("@components/modals/stacked-drawer", () => {
  const Slot = ({ children }: { children?: ReactNode }): ReactNode => children
  return { StackedDrawer: { Body: Slot, Footer: Slot, Close: Slot } }
})

vi.mock("@components/modals/stacked-focus-modal", () => {
  const Slot = ({ children }: { children?: ReactNode }): ReactNode => children
  return { StackedFocusModal: { Body: Slot, Footer: Slot, Close: Slot } }
})

describe("PriceListCustomerGroupRuleForm", () => {
  afterEach(cleanup)

  it("lists the seller's customer groups", () => {
    render(
      <MemoryRouter>
        <PriceListCustomerGroupRuleForm
          type="drawer"
          state={[]}
          setState={vi.fn()}
        />
      </MemoryRouter>
    )

    expect(screen.getByText("VIP")).toBeTruthy()
    expect(screen.getByText("Toptan")).toBeTruthy()
  })
})
