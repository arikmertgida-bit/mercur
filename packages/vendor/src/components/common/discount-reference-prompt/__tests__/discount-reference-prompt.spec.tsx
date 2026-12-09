// @vitest-environment jsdom
import { ClientError } from "@mercurjs/client"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { FetchQueryError } from "../../../../lib/client/client"
import {
  DISCOUNT_REFERENCE_HISTORY_INCOMPLETE_CODE,
  openDiscountReferencePrompt,
} from "../../../../lib/discount-reference-bridge"
import { DiscountReferencePromptMount } from "../discount-reference-prompt"

const SERVER_MESSAGE = [
  "Bu indirim henüz kaydedilemez: ürünün indirim başlangıcından önceki 10 günün her birinde kayıtlı fiyatı olmalıdır.",
  "Deneme Ürünü: eksik gün 8, en erken başlangıç 18 Aralık 2026",
].join("\n")

const refusal = (): ClientError =>
  new ClientError(
    SERVER_MESSAGE,
    "Bad Request",
    400,
    DISCOUNT_REFERENCE_HISTORY_INCOMPLETE_CODE
  )

describe("DiscountReferencePromptMount", () => {
  afterEach(cleanup)

  it("opens with the server's own text when the discount is refused for missing price history", () => {
    render(<DiscountReferencePromptMount />)
    expect(screen.queryByTestId("discount-reference-prompt")).toBeNull()

    let handled = false
    act(() => {
      handled = openDiscountReferencePrompt(refusal())
    })

    expect(handled).toBe(true)
    const dialog = screen.getByRole("alertdialog")
    expect(dialog.textContent).toContain("discountReference.title")
    expect(dialog.textContent).toContain("discountReference.description")

    const message = screen.getByTestId("discount-reference-prompt-message")
    expect(message.textContent).toBe(SERVER_MESSAGE)
    expect(message.className).toContain("whitespace-pre-line")
    expect(dialog.getAttribute("aria-describedby")).toBeTruthy()
  })

  it("closes with the OK button", () => {
    render(<DiscountReferencePromptMount />)
    act(() => {
      openDiscountReferencePrompt(refusal())
    })

    fireEvent.click(screen.getByTestId("discount-reference-prompt-ok"))

    expect(screen.queryByTestId("discount-reference-prompt")).toBeNull()
  })

  it("also recognises the refusal from a fetchQuery call (removing a promotion from its campaign)", () => {
    render(<DiscountReferencePromptMount />)

    let handled = false
    act(() => {
      handled = openDiscountReferencePrompt(
        new FetchQueryError(
          SERVER_MESSAGE,
          400,
          DISCOUNT_REFERENCE_HISTORY_INCOMPLETE_CODE
        )
      )
    })

    expect(handled).toBe(true)
    expect(
      screen.getByTestId("discount-reference-prompt-message").textContent
    ).toBe(SERVER_MESSAGE)
  })

  it("leaves every other error to the caller's toast", () => {
    render(<DiscountReferencePromptMount />)

    let handled = true
    act(() => {
      handled =
        openDiscountReferencePrompt(
          new ClientError("Promotion not owned", "Bad Request", 400, "promotion_product_not_owned")
        ) ||
        openDiscountReferencePrompt(new FetchQueryError("Server error", 500)) ||
        openDiscountReferencePrompt(new Error("network down"))
    })

    expect(handled).toBe(false)
    expect(screen.queryByTestId("discount-reference-prompt")).toBeNull()
  })
})
