// @vitest-environment jsdom
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { beforeEach, describe, expect, it } from "vitest"

// index.html sets the theme class before the first paint so the panel never
// flashes light before React's ThemeProvider runs. It must agree with
// packages/vendor/src/providers/theme-provider (key, default dark, saved choice).
const html = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), "../../index.html"),
  "utf8"
)

const readThemeScript = (): string => {
  const match = html.match(/<script id="kayi-theme-init">([\s\S]*?)<\/script>/)
  return match ? match[1] : ""
}

type SystemQuery = (query: string) => { matches: boolean; media: string }

let systemQuery: SystemQuery = (query) => ({ matches: false, media: query })

// Runs the inline script against the test's window, storage and document.
const runThemeScript = (): void => {
  const run = new Function("window", "localStorage", "document", readThemeScript())
  run({ matchMedia: systemQuery }, localStorage, document)
}

const stubSystemPreference = (dark: boolean): void => {
  systemQuery = (query) => ({
    matches: dark && query === "(prefers-color-scheme: dark)",
    media: query,
  })
}

describe("index.html theme script", () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.className = ""
    document.documentElement.style.colorScheme = ""
    stubSystemPreference(false)
  })

  it("is in the head, before the app module", () => {
    const head = html.slice(0, html.indexOf("</head>"))
    expect(head).toContain('<script id="kayi-theme-init">')
    expect(html.indexOf("kayi-theme-init")).toBeLessThan(html.indexOf("/src/main.tsx"))
  })

  it("paints dark when nothing is saved", () => {
    runThemeScript()
    expect(document.documentElement.classList.contains("dark")).toBe(true)
    expect(document.documentElement.style.colorScheme).toBe("dark")
  })

  it("paints dark for an unknown saved value", () => {
    localStorage.setItem("medusa_admin_theme", "sepia")
    runThemeScript()
    expect(document.documentElement.classList.contains("dark")).toBe(true)
  })

  it("keeps a saved light choice", () => {
    localStorage.setItem("medusa_admin_theme", "light")
    runThemeScript()
    expect(document.documentElement.classList.contains("light")).toBe(true)
    expect(document.documentElement.classList.contains("dark")).toBe(false)
  })

  it("follows the system for a saved system choice", () => {
    localStorage.setItem("medusa_admin_theme", "system")
    stubSystemPreference(true)
    runThemeScript()
    expect(document.documentElement.classList.contains("dark")).toBe(true)
  })
})
