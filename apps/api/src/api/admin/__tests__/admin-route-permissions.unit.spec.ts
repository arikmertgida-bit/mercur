import fs from "fs"
import path from "path"
import "@mercurjs/core/permissions/index"
import { matchAdminRoute } from "@mercurjs/core/api/admin/core-route-permissions"
import { getPermission } from "@mercurjs/core/permissions/registry"

import { kayiAdminRoutePermissions } from "../../../permissions"

const ADMIN_DIR = path.join(__dirname, "..")
const METHODS = ["GET", "POST", "DELETE"] as const

type RouteFile = { url: string; methods: string[]; open: boolean }

const crawl = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      return entry.name === "__tests__" ? [] : crawl(full)
    }
    return entry.name === "route.ts" ? [full] : []
  })

const routes: RouteFile[] = crawl(ADMIN_DIR).map((file) => {
  const content = fs.readFileSync(file, "utf-8")
  const relative = path
    .relative(ADMIN_DIR, path.dirname(file))
    .replace(/\\/g, "/")
    .replace(/\[([^\]]+)\]/g, "sample_$1")
  return {
    url: `/admin/${relative}`,
    methods: METHODS.filter((method) =>
      new RegExp(`export\\s+(const|async function|function)\\s+${method}\\b`).test(content)
    ),
    open: /export\s+const\s+AUTHENTICATE\s*=\s*false/.test(content),
  }
})

describe("Kayı admin route permissions", () => {
  it("every Kayı admin route is in the route map", () => {
    const methods = routes.flatMap((route) => route.methods)
    expect(methods.length).toBeGreaterThanOrEqual(26)

    const missing = routes
      .filter((route) => !route.open)
      .flatMap((route) =>
        route.methods
          .filter((method) => !matchAdminRoute(route.url, method)?.length)
          .map((method) => `${method} ${route.url}`)
      )

    expect(missing).toEqual([])
  })

  it("only asks for admin rights that exist", () => {
    const unknown = routes
      .filter((route) => !route.open)
      .flatMap((route) =>
        route.methods.flatMap((method) => matchAdminRoute(route.url, method) ?? [])
      )
      .filter(({ key, right }) => {
        const definition = getPermission(key)
        return (
          !definition?.surface.includes("admin") || !definition.rights.includes(right)
        )
      })
      .map(({ key, right }) => `${key}:${right}`)

    expect(unknown).toEqual([])
  })

  it("keeps admin team routes and the support inbox behind their own rights", () => {
    expect(kayiAdminRoutePermissions.length).toBeGreaterThan(0)
    expect(matchAdminRoute("/admin/admin-invites", "POST")).toEqual([
      { key: "users", right: "edit" },
    ])
    expect(matchAdminRoute("/admin/admin-grants", "GET")).toEqual([
      { key: "users", right: "view" },
    ])
    expect(matchAdminRoute("/admin/custom/messenger-token", "GET")).toEqual([
      { key: "messages", right: "edit" },
    ])
    expect(matchAdminRoute("/admin/product-reports/pr_1", "DELETE")).toEqual([
      { key: "product_reports", right: "manage" },
    ])
  })
})
