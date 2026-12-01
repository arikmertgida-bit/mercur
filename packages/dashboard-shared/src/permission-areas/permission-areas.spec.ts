import { describe, expect, it } from "vitest"

import {
  PermissionAreasSchema,
  createRoleGrants,
  isRightAvailable,
  isRightLocked,
  requiredRights,
  toggleAreaRight,
  type PermissionAreas,
} from "./permission-areas"

const ADMINISTRATION = "role_administration"
const SUPPORT = "role_support"

const DATA: PermissionAreas = {
  areas: [
    { id: "stores", min_right: "view", max_right: "edit", requires: [] },
    {
      id: "approval",
      min_right: "edit",
      max_right: "edit",
      requires: [{ from: "view", area: "stores", right: "view" }],
    },
    { id: "catalog", max_right: "manage", requires: [] },
    {
      id: "products",
      max_right: "manage",
      requires: [
        { from: "view", area: "catalog", right: "view" },
        { from: "edit", area: "stores", right: "view" },
      ],
    },
  ],
  templates: { [SUPPORT]: { stores: "view" } },
}

const { areas } = DATA
const grants = createRoleGrants(ADMINISTRATION)

describe("permission table rules", () => {
  it("reads a table with and without a lowest right", () => {
    expect(PermissionAreasSchema.parse(DATA)).toEqual(DATA)
    expect(
      PermissionAreasSchema.safeParse({ areas: [{ id: "x" }], templates: {} }).success
    ).toBe(false)
  })

  it("checks the lower boxes, unchecks the higher ones", () => {
    expect(toggleAreaRight({}, areas, "catalog", "manage", true)).toEqual({ catalog: "manage" })
    expect(toggleAreaRight({ catalog: "manage" }, areas, "catalog", "edit", true)).toEqual({ catalog: "manage" })
    expect(toggleAreaRight({ catalog: "manage" }, areas, "catalog", "edit", false)).toEqual({ catalog: "view" })
    expect(toggleAreaRight({ catalog: "manage" }, areas, "catalog", "view", false)).toEqual({})
  })

  it("offers one box for an area whose lowest right is its highest", () => {
    const approval = areas[1]
    expect(isRightAvailable(approval, "view")).toBe(false)
    expect(isRightAvailable(approval, "edit")).toBe(true)
    expect(isRightAvailable(approval, "manage")).toBe(false)

    const checked = toggleAreaRight({}, areas, "approval", "edit", true)
    expect(checked).toEqual({ approval: "edit", stores: "view" })
    expect(toggleAreaRight(checked, areas, "approval", "edit", false)).toEqual({ stores: "view" })
  })

  it("checks and locks what another area needs, per right", () => {
    expect(toggleAreaRight({}, areas, "products", "view", true)).toEqual({ products: "view", catalog: "view" })

    const edited = toggleAreaRight({}, areas, "products", "edit", true)
    expect(edited).toEqual({ products: "edit", catalog: "view", stores: "view" })

    const required = requiredRights({ ...edited, approval: "edit" }, areas)
    expect(required.get("stores")).toEqual({ right: "view", requiredBy: ["approval", "products"] })
    expect(isRightLocked(required, "stores", "view")).toBe(true)
    expect(isRightLocked(required, "stores", "edit")).toBe(false)
    expect(isRightLocked(required, "products", "view")).toBe(false)
  })
})

describe("role grants", () => {
  it("starts a role from its template and administration from every right", () => {
    expect(grants.templateFor(SUPPORT, DATA)).toEqual({ stores: "view" })
    expect(grants.templateFor("", DATA)).toEqual({})
    expect(grants.templateFor(ADMINISTRATION, DATA)).toEqual({
      stores: "edit",
      approval: "edit",
      catalog: "manage",
      products: "manage",
    })
  })

  it("sends nothing for administration, null for the template and the boxes otherwise", () => {
    expect(grants.permissionsPayload(ADMINISTRATION, { stores: "view" }, DATA)).toBeUndefined()
    expect(grants.permissionsPayload(SUPPORT, { stores: "view" }, DATA)).toBeNull()
    expect(grants.permissionsPayload(SUPPORT, { catalog: "view" }, DATA)).toEqual({ catalog: "view" })
  })

  it("edits a stored grant, or the template when there is none", () => {
    expect(grants.effectiveGrant(SUPPORT, { catalog: "edit" }, DATA)).toEqual({ catalog: "edit" })
    expect(grants.effectiveGrant(SUPPORT, null, DATA)).toEqual({ stores: "view" })
    expect(grants.effectiveGrant(ADMINISTRATION, { catalog: "edit" }, DATA).products).toBe("manage")
  })

  it("asks every role but administration for a checked box", () => {
    expect(grants.grantsSomething({ role_id: SUPPORT, permissions: {} })).toBe(false)
    expect(grants.grantsSomething({ role_id: SUPPORT, permissions: { stores: "view" } })).toBe(true)
    expect(grants.grantsSomething({ role_id: ADMINISTRATION, permissions: {} })).toBe(true)
  })
})
