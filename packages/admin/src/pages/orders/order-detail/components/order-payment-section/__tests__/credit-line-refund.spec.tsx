// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { CreditLineRefund, CreditLineRefundEntry } from "../credit-line-refund"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string): string => key }),
}))

const storeCreditRefund: CreditLineRefundEntry = {
  id: "ordcl_01TEST",
  amount: -150,
  reference: "store_credit-refund",
  reference_id: "ref_01TEST",
  created_at: new Date("2026-12-01T10:00:00Z"),
}

describe("CreditLineRefund", () => {
  afterEach(() => {
    cleanup()
  })

  it("renders a negative credit line instead of crashing the payment section", () => {
    render(
      <TooltipProvider>
        <CreditLineRefund creditLine={storeCreditRefund} currencyCode="try" />
      </TooltipProvider>
    )

    const row = screen.getByTestId("order-payment-credit-line-refund")
    expect(row.textContent).toContain("store credit refund")
    expect(row.textContent).toContain("150")
  })
})
