// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

import { SearchProvider } from "../search-provider"
import { useSearch } from "../use-search"

vi.mock("../../../components/search", () => ({
  Search: (): null => null,
}))

vi.mock("../../sidebar-provider", () => ({
  useSidebar: (): { mobile: boolean; toggle: (side: string) => void } => ({
    mobile: false,
    toggle: (): void => undefined,
  }),
}))

const ShowOpen = (): React.JSX.Element => {
  const { open } = useSearch()
  return <span data-testid="open">{String(open)}</span>
}

const pressShortcut = (init: KeyboardEventInit): KeyboardEvent => {
  const event = new KeyboardEvent("keydown", { key: "k", cancelable: true, ...init })
  act(() => {
    document.dispatchEvent(event)
  })
  return event
}

describe("SearchProvider shortcut", () => {
  afterEach(() => {
    cleanup()
  })

  it("Ctrl+K and Cmd+K toggle the panel search and keep the browser's own search from opening", () => {
    render(
      <MemoryRouter>
        <SearchProvider>
          <ShowOpen />
        </SearchProvider>
      </MemoryRouter>
    )

    const ctrl = pressShortcut({ ctrlKey: true })
    expect(ctrl.defaultPrevented).toBe(true)
    expect(screen.getByTestId("open").textContent).toBe("true")

    const meta = pressShortcut({ metaKey: true })
    expect(meta.defaultPrevented).toBe(true)
    expect(screen.getByTestId("open").textContent).toBe("false")
  })

  it("leaves a plain k alone", () => {
    render(
      <MemoryRouter>
        <SearchProvider>
          <ShowOpen />
        </SearchProvider>
      </MemoryRouter>
    )

    const plain = pressShortcut({})
    expect(plain.defaultPrevented).toBe(false)
    expect(screen.getByTestId("open").textContent).toBe("false")
  })
})
