// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ThemeProvider } from "../theme-provider"
import { useTheme } from "../use-theme"

// Key and values are shared with the pre-paint script in the app's index.html
// (apps/admin-test/index.html); a user's saved choice must keep working.
const THEME_KEY = "medusa_admin_theme"

const stubSystemPreference = (dark: boolean): void => {
  vi.stubGlobal(
    "matchMedia",
    (query: string): MediaQueryList => {
      const list = new EventTarget()
      return Object.assign(list, {
        matches: dark && query === "(prefers-color-scheme: dark)",
        media: query,
        onchange: null,
        addListener: (): void => undefined,
        removeListener: (): void => undefined,
      })
    }
  )
}

const ShowTheme = (): React.JSX.Element => {
  const { theme } = useTheme()
  return <span data-testid="theme">{theme}</span>
}

const renderProvider = (): void => {
  render(
    <ThemeProvider>
      <ShowTheme />
    </ThemeProvider>
  )
}

describe("ThemeProvider", () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.className = ""
    stubSystemPreference(false)
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it("defaults to dark when nothing is saved, even on a light system", () => {
    renderProvider()

    expect(screen.getByTestId("theme").textContent).toBe("dark")
    expect(document.documentElement.classList.contains("dark")).toBe(true)
    expect(document.documentElement.style.colorScheme).toBe("dark")
  })

  it("falls back to dark for an unknown saved value", () => {
    localStorage.setItem(THEME_KEY, "sepia")
    renderProvider()

    expect(screen.getByTestId("theme").textContent).toBe("dark")
    expect(document.documentElement.classList.contains("dark")).toBe(true)
  })

  it("keeps a saved light choice", () => {
    localStorage.setItem(THEME_KEY, "light")
    renderProvider()

    expect(screen.getByTestId("theme").textContent).toBe("light")
    expect(document.documentElement.classList.contains("light")).toBe(true)
    expect(document.documentElement.classList.contains("dark")).toBe(false)
  })

  it("keeps a saved system choice and follows the system", () => {
    localStorage.setItem(THEME_KEY, "system")
    renderProvider()

    expect(screen.getByTestId("theme").textContent).toBe("system")
    expect(document.documentElement.classList.contains("light")).toBe(true)
  })
})
