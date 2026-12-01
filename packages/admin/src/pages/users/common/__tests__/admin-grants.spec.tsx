// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import { PermissionAreasFields, type PermissionAreas } from "@mercurjs/dashboard-shared"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { FormProvider, useForm, useWatch } from "react-hook-form"
import { afterEach, describe, expect, it, vi } from "vitest"

import { AdminGrantCell } from "../admin-grant-cell"
import { ADMIN_ROLE, ADMIN_ROLE_OPTIONS, InviteAdminUserSchema, adminGrants } from "../admin-grants"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string): string => key, i18n: { language: "tr" } }),
}))

const DATA: PermissionAreas = {
  areas: [
    { id: "stores", min_right: "view", max_right: "edit", requires: [] },
    { id: "store_approval", min_right: "edit", max_right: "edit", requires: [{ from: "view", area: "stores", right: "view" }] },
    { id: "messages", min_right: "edit", max_right: "edit", requires: [] },
    { id: "orders", min_right: "view", max_right: "manage", requires: [] },
  ],
  templates: { [ADMIN_ROLE.SUPPORT]: { stores: "view", orders: "view", messages: "edit" } },
}

vi.mock("../../../../hooks/api/admin-team", () => ({
  useAdminPermissionAreas: () => ({ data: DATA }),
  useAdminGrants: () => ({
    data: {
      founder_user_id: "user_founder",
      grants: [
        { user_id: "user_support", invite_id: null, role_id: ADMIN_ROLE.SUPPORT, permissions: null },
        { user_id: "user_custom", invite_id: null, role_id: ADMIN_ROLE.CATALOG, permissions: { orders: "view" } },
        { user_id: null, invite_id: "invite_1", role_id: ADMIN_ROLE.ACCOUNTING, permissions: null },
      ],
    },
  }),
}))

const Grant = (): ReactNode => (
  <output data-testid="grant">{JSON.stringify(useWatch({ name: "permissions" }))}</output>
)

const Harness = (): ReactNode => {
  const form = useForm({
    defaultValues: {
      role_id: ADMIN_ROLE.SUPPORT,
      permissions: adminGrants.templateFor(ADMIN_ROLE.SUPPORT, DATA),
    },
  })
  return (
    <FormProvider {...form}>
      <PermissionAreasFields data={DATA} roles={ADMIN_ROLE_OPTIONS} grants={adminGrants} />
      <Grant />
    </FormProvider>
  )
}

const box = (area: string, right: string): HTMLElement | null =>
  screen.queryByTestId(`member-permissions-row-${area}-${right}`)

const click = (element: HTMLElement | null): void => {
  if (!element) {
    throw new Error("box not found")
  }
  fireEvent.click(element)
}

const grant = (): string | null => screen.getByTestId("grant").textContent

const cell = (props: { userId?: string; inviteId?: string; insideLink?: boolean }): HTMLElement =>
  render(
    <TooltipProvider>
      <AdminGrantCell {...props} />
    </TooltipProvider>
  ).container

afterEach(cleanup)

describe("admin permission checkboxes", () => {
  it("offers approval and messages as one box each", () => {
    render(<Harness />)
    expect(box("messages", "view")).toBeNull()
    expect(box("messages", "manage")).toBeNull()
    expect(box("messages", "edit")?.getAttribute("data-state")).toBe("checked")

    click(box("messages", "edit"))
    expect(grant()).toBe(JSON.stringify({ stores: "view", orders: "view" }))
    click(box("messages", "edit"))

    click(box("store_approval", "edit"))
    expect(box("stores", "view")?.hasAttribute("disabled")).toBe(true)
    expect(screen.getByTestId("member-permissions-custom-badge")).toBeTruthy()
  })

  it("needs a role, an e-mail and at least one box", () => {
    const base = { email: "x@kayi.test", role_id: ADMIN_ROLE.SUPPORT, permissions: { orders: "view" } }
    expect(InviteAdminUserSchema.safeParse(base).success).toBe(true)
    expect(InviteAdminUserSchema.safeParse({ ...base, email: "x" }).success).toBe(false)
    expect(InviteAdminUserSchema.safeParse({ ...base, role_id: "" }).success).toBe(false)
    expect(InviteAdminUserSchema.safeParse({ ...base, permissions: {} }).success).toBe(false)
    expect(
      InviteAdminUserSchema.safeParse({ ...base, role_id: ADMIN_ROLE.ADMINISTRATION, permissions: {} }).success
    ).toBe(true)
  })
})

describe("admin grant cell", () => {
  it("marks the founder", () => {
    cell({ userId: "user_founder" })
    expect(screen.getByTestId("admin-grant-founder").textContent).toBe("users.founder")
  })

  it("names the role of a user and of a pending invite", () => {
    expect(cell({ userId: "user_support" }).textContent).toBe("users.adminRoles.support")
    cleanup()
    expect(cell({ inviteId: "invite_1" }).textContent).toBe("users.adminRoles.accounting")
    cleanup()
    expect(cell({ userId: "user_unknown" }).textContent).toBe("-")
  })

  it("marks own boxes, without a control inside a link", () => {
    cell({ userId: "user_custom" })
    expect(screen.getByTestId("admin-grant-user_custom-custom").tagName).toBe("BUTTON")
    cleanup()
    const container = cell({ userId: "user_custom", insideLink: true })
    expect(screen.getByTestId("admin-grant-user_custom-custom")).toBeTruthy()
    expect(container.querySelector("button")).toBeNull()
  })
})
