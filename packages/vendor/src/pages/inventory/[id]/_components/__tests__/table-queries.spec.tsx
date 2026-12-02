// @vitest-environment jsdom
import { renderHook } from "@testing-library/react"
import { ReactNode } from "react"
import { MemoryRouter } from "react-router-dom"
import { describe, expect, it } from "vitest"

import { useLocationLevelTableQuery } from "../location-levels-table/use-location-list-table-query"
import { useReservationsTableQuery } from "../reservations-table/use-reservation-list-table-query"

const wrapper = ({ children }: { children: ReactNode }): ReactNode => (
  <MemoryRouter initialEntries={["/inventory/iitem_1?loc_offset=20&res_offset=40"]}>
    {children}
  </MemoryRouter>
)

// Both tables sit on the same page: each pages through its own query params.
describe("inventory item detail tables", () => {
  it("pages the stock locations", () => {
    const { result } = renderHook(
      () => useLocationLevelTableQuery({ prefix: "loc" }),
      { wrapper }
    )
    expect(result.current.searchParams.offset).toBe(20)
  })

  it("pages the reservations", () => {
    const { result } = renderHook(
      () => useReservationsTableQuery({ prefix: "res" }),
      { wrapper }
    )
    expect(result.current.searchParams.offset).toBe(40)
  })
})
