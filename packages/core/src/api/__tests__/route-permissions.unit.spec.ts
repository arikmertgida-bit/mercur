jest.mock("sanitize-html", () =>
  Object.assign(
    jest.fn((value: string) => value),
    { simpleTransform: jest.fn() }
  )
)

import fs from "fs"
import path from "path"
import { MiddlewareRoute } from "@medusajs/framework/http"
import { PermissionRequirement } from "@mercurjs/types"

import { adminMiddlewares } from "../admin/middlewares"
import { vendorMiddlewares } from "../vendor/middlewares"
import {
  matchAdminRoute,
  matchBodyPermissions,
  matchCoreRoutePermission,
} from "../admin/core-route-permissions"
import { restrictedFieldsFor } from "../utils/redact-restricted-fields"
import { REQUIRED_PERMISSION } from "../utils/permissions-middleware"
import { getPermission } from "../../permissions"

const API_DIR = path.join(__dirname, "..")
const METHODS = ["GET", "POST", "DELETE"] as const

// Reachable without a seller context or intentionally self-service.
const VENDOR_EXEMPT = [
  /^\/vendor\/sellers$/,
  /^\/vendor\/sellers\/select$/,
  /^\/vendor\/sellers\/me$/,
  /^\/vendor\/stores$/,
  /^\/vendor\/feature-flags$/,
  /^\/vendor\/members\/me$/,
  /^\/vendor\/members\/invites\/accept$/,
]

type RouteFile = { file: string; path: string; methods: string[] }

const crawl = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      return entry.name === "__tests__" ? [] : crawl(full)
    }
    return entry.name === "route.ts" ? [full] : []
  })

const routeFiles = (surface: "admin" | "vendor"): RouteFile[] =>
  crawl(path.join(API_DIR, surface)).map((file) => {
    const content = fs.readFileSync(file, "utf-8")
    const url =
      "/" +
      path
        .relative(API_DIR, path.dirname(file))
        .replace(/\\/g, "/")
        .replace(/\[([^\]]+)\]/g, "sample_$1")

    return {
      file,
      path: url,
      methods: METHODS.filter((method) =>
        new RegExp(`export\\s+(const|async function|function)\\s+${method}\\b`).test(content)
      ),
      authenticated: !/export\s+const\s+AUTHENTICATE\s*=\s*false/.test(content),
    }
  }).filter((route) => route.authenticated) as RouteFile[]

const matcherToRegex = (matcher: string | RegExp): RegExp => {
  if (matcher instanceof RegExp) {
    return matcher
  }
  const source = matcher
    .split("/")
    .map((segment) =>
      segment === "*"
        ? ".*"
        : segment.startsWith(":")
          ? "[^/]+"
          : segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\*/g, ".*")
    )
    .join("/")
  return new RegExp(`^${source}$`)
}

const routeRequirements = (
  routes: MiddlewareRoute[],
  url: string,
  method: string
): PermissionRequirement[] =>
  routes
    .filter((route) => {
      const methods = route.method
        ? Array.isArray(route.method)
          ? route.method
          : [route.method]
        : undefined
      return (
        (!methods || methods.includes(method as never)) &&
        matcherToRegex(route.matcher as string | RegExp).test(url)
      )
    })
    .flatMap((route) => route.middlewares ?? [])
    .map(
      (middleware) =>
        (middleware as unknown as Record<symbol, PermissionRequirement | undefined>)[
          REQUIRED_PERMISSION
        ]
    )
    .filter((requirement): requirement is PermissionRequirement => !!requirement)

describe("route permissions", () => {
  it("every authenticated vendor route declares a permission", () => {
    const missing = routeFiles("vendor").flatMap((route) =>
      VENDOR_EXEMPT.some((pattern) => pattern.test(route.path))
        ? []
        : route.methods
            .filter(
              (method) =>
                !routeRequirements(vendorMiddlewares, route.path, method).length
            )
            .map((method) => `${method} ${route.path}`)
    )

    expect(missing).toEqual([])
  })

  it("every Mercur admin route declares a permission", () => {
    const missing = routeFiles("admin").flatMap((route) =>
      route.methods
        .filter(
          (method) =>
            !routeRequirements(adminMiddlewares, route.path, method).length &&
            matchCoreRoutePermission(route.path, method) === undefined
        )
        .map((method) => `${method} ${route.path}`)
    )

    expect(missing).toEqual([])
  })

  it("only references permissions that exist for the surface", () => {
    const unknown = (["admin", "vendor"] as const).flatMap((surface) => {
      const routes = surface === "admin" ? adminMiddlewares : vendorMiddlewares
      return routes
        .flatMap((route) => route.middlewares ?? [])
        .map(
          (middleware) =>
            (middleware as unknown as Record<symbol, PermissionRequirement | undefined>)[
              REQUIRED_PERMISSION
            ]
        )
        .filter((requirement): requirement is PermissionRequirement => !!requirement)
        .filter((requirement) => {
          const definition = getPermission(requirement.key)
          return (
            !definition ||
            !definition.surface.includes(surface) ||
            !definition.rights.includes(requirement.right)
          )
        })
        .map((requirement) => `${surface} ${requirement.key}:${requirement.right}`)
    })

    expect([...new Set(unknown)]).toEqual([])
  })

  it("lets an admin read and edit their own profile without users permissions", () => {
    expect(matchCoreRoutePermission("/admin/users/me", "GET")).toBeNull()
    expect(matchCoreRoutePermission("/admin/users/me", "POST")).toBeNull()
    expect(matchCoreRoutePermission("/admin/users/user_1", "POST")).toEqual({
      key: "users",
      right: "edit",
    })
  })

  it("lets any admin read the store but gates writes", () => {
    expect(matchCoreRoutePermission("/admin/stores", "GET")).toBeNull()
    expect(matchCoreRoutePermission("/admin/stores/store_1", "GET")).toBeNull()
    expect(matchCoreRoutePermission("/admin/stores/store_1", "POST")).toEqual({
      key: "store",
      right: "edit",
    })
    expect(
      matchCoreRoutePermission("/admin/stores/store_1/locales", "GET")
    ).toEqual({ key: "store", right: "view" })
  })

  it("maps every Mercur admin route, whatever its own middlewares check", () => {
    const missing = routeFiles("admin").flatMap((route) =>
      route.methods
        .filter((method) => matchAdminRoute(route.path, method) === undefined)
        .map((method) => `${method} ${route.path}`)
    )

    expect(missing).toEqual([])
  })

  it("leaves unknown routes unmapped and reads paths as Express does", () => {
    expect(matchAdminRoute("/admin/something-new", "GET")).toBeUndefined()
    expect(matchAdminRoute("/admin/Sellers/sel_1/Approve/", "post")).toEqual([
      { key: "sellers.approval", right: "edit" },
    ])
    expect(matchAdminRoute("/admin/sellers/sel_1/payment-details", "POST")).toEqual([
      { key: "sellers.payment_details", right: "edit" },
    ])
    expect(matchAdminRoute("/admin/sellers/sel_1/members/invite", "POST")).toEqual([
      { key: "members.invites", right: "edit" },
    ])
    expect(matchAdminRoute("/admin/feature-flags", "HEAD")).toBeNull()
    expect(matchAdminRoute("/admin/search", "GET")).toEqual([
      { key: "store", right: "edit" },
    ])
  })

  it("asks for the right a request body would use", () => {
    expect(
      matchBodyPermissions("/admin/products/batch", "POST", { delete: ["prod_1"] })
    ).toEqual([{ key: "products", right: "manage" }])
    expect(
      matchBodyPermissions("/admin/products/prod_1/variants/batch/", "POST", {
        delete: ["variant_1"],
      })
    ).toEqual([{ key: "products", right: "manage" }])
    expect(
      matchBodyPermissions("/admin/products/batch", "POST", { update: [], delete: [] })
    ).toEqual([])
    expect(
      matchBodyPermissions("/admin/sellers/sel_1", "POST", {
        name: "Store",
        status: "open",
        is_premium: true,
      })
    ).toEqual([
      { key: "sellers.approval", right: "edit" },
      { key: "sellers.premium", right: "edit" },
    ])
    expect(matchBodyPermissions("/admin/sellers/sel_1", "POST", { name: "Store" })).toEqual([])
    expect(matchBodyPermissions("/admin/sellers/sel_1", "POST", undefined)).toEqual([])
  })

  it("hides a store's bank details without the right to see them", () => {
    expect([...restrictedFieldsFor({ sellers: "view" })]).toEqual([
      "payment_details",
      "payout_account",
    ])
    expect(restrictedFieldsFor({ "sellers.payment_details": "view" }).size).toBe(0)
  })
})
