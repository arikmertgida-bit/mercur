import fs from "fs"
import path from "path"
import { describe, expect, test } from "vitest"

/**
 * Kayı's own pages (apps/admin-test) are not in ROUTE_PERMISSIONS: the sidebar
 * reads `config.permissions` and the router `handle.permissions`. A page that
 * declares neither is open to every team member and answers with 403s.
 */

const ROUTES = path.resolve(__dirname, "../../../../../../apps/admin-test/src/routes")

const pages = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      return pages(full)
    }
    return entry.name === "page.tsx" ? [full] : []
  })

const exported = (source: string, name: string): string | null =>
  source.match(new RegExp(`export const ${name}\\b[^=]*= \\{[\\s\\S]*?\\n\\};?\\n`))?.[0] ?? null

const declared = (block: string | null): string[] => {
  const permissions = block?.match(/^ {2}permissions: (\[[^\]]*\]|"[^"]*")/m)?.[1] ?? ""
  return [...permissions.matchAll(/"([^"]+)"/g)].map((match) => match[1]).sort()
}

describe("Kayı's admin pages declare their permission", () => {
  const files = pages(ROUTES).map((file) => ({
    name: path.relative(ROUTES, file).split(path.sep).join("/"),
    source: fs.readFileSync(file, "utf-8"),
  }))

  test("scans the pages", () => {
    expect(files.length).toBeGreaterThanOrEqual(14)
  })

  test("nothing overrides the panel's own landing redirect", () => {
    expect(files.map(({ name }) => name)).not.toContain("page.tsx")
  })

  test.each(files)("$name", ({ source }) => {
    const handle = declared(exported(source, "handle"))
    expect(handle.length).toBeGreaterThan(0)

    const config = exported(source, "config")
    if (config) {
      expect(declared(config)).toEqual(handle)
    }
  })
})
