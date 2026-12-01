import fs from "fs"
import path from "path"

import "@mercurjs/core/permissions/index"
import {
  ADMIN_PERMISSION_AREAS,
  ADMIN_ROLES,
  BASE_ADMIN_PERMISSIONS,
  FOUNDER_ONLY_PERMISSIONS,
} from "../admin-areas"

/**
 * The admin panel names a missing permission by the invite row it belongs to
 * and offers the server's roles. The panel files are read as text: apps/api
 * cannot compile another package.
 */
const PANEL = path.resolve(__dirname, "../../../../../../packages/admin/src")
const labels = fs.readFileSync(path.join(PANEL, "lib/permissions/permission-labels.ts"), "utf-8")
const roles = fs.readFileSync(path.join(PANEL, "pages/users/common/admin-grants.ts"), "utf-8")

const block = (source: string, name: string): string => {
  const start = source.indexOf(`export const ${name}`)
  const end = source.indexOf("\n}", start)
  if (start < 0 || end < 0) {
    throw new Error(`${name} not found`)
  }
  return source.slice(start, end)
}

const keysOf = (name: string): string[] =>
  [...block(labels, name).matchAll(/^\s*"?([a-z_.]+)"?: "[a-zA-Z]+",?$/gm)].map((match) => match[1])

const panelAreas = Object.fromEntries(
  [
    ...block(labels, "PERMISSION_KEY_AREAS").matchAll(
      /^\s*"?([a-z_.]+)"?: \{ area: "([a-z_]+)", max: "(view|edit|manage)" \},?$/gm
    ),
  ].map((match) => [match[1], { area: match[2], max: match[3] }])
)

describe("admin panel permission names follow the admin areas", () => {
  it("maps every area key to its row and highest right", () => {
    const serverMap = Object.fromEntries(
      ADMIN_PERMISSION_AREAS.flatMap((area) =>
        area.keys.map((key) => [key.key, { area: area.id, max: key.max ?? area.max_right }])
      )
    )
    expect(panelAreas).toEqual(serverMap)
  })

  it("names every always-on key and every founder-only key", () => {
    const others = keysOf("PERMISSION_KEY_OTHER_LABELS")
    expect(others.length).toBeGreaterThan(0)
    for (const key of Object.keys(BASE_ADMIN_PERMISSIONS)) {
      expect(key in panelAreas || others.includes(key)).toBe(true)
    }
    expect(keysOf("FOUNDER_ONLY_KEY_LABELS").sort()).toEqual([...FOUNDER_ONLY_PERMISSIONS].sort())
  })

  it("offers the server's roles in the same order", () => {
    const offered = [...block(roles, "ADMIN_ROLE").matchAll(/"(role_admin_[a-z]+)"/g)].map((match) => match[1])
    expect(offered).toEqual([...ADMIN_ROLES])
  })
})
