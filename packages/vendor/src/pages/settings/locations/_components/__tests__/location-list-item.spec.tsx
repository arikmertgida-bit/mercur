// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react"
import { ComponentProps, ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

import LocationListItem from "../location-list-item"

type Callbacks = {
  onSuccess?: () => void
  onError?: (error: Error) => void
}
type DeleteCall = (variables: undefined, callbacks?: Callbacks) => void
type MenuAction = { onClick?: () => Promise<void> | void }
type MenuGroup = { actions: MenuAction[] }

const deleteOutcome = vi.hoisted((): { error: Error | null } => ({
  error: null,
}))
const settle = (callbacks?: Callbacks): void => {
  if (deleteOutcome.error) {
    callbacks?.onError?.(deleteOutcome.error)
    return
  }
  callbacks?.onSuccess?.()
}
const mutate = vi.hoisted(() => vi.fn<DeleteCall>())
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
const menu = vi.hoisted((): { groups: MenuGroup[] } => ({ groups: [] }))

vi.mock("@hooks/api/stock-locations", () => ({
  useDeleteStockLocation: () => ({ mutate }),
}))

vi.mock("@medusajs/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@medusajs/ui")>()),
  toast,
  usePrompt: () => async (): Promise<boolean> => true,
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string): string => key,
    i18n: { language: "en" },
  }),
}))

vi.mock("@components/common/action-menu", () => ({
  ActionMenu: ({ groups }: { groups: MenuGroup[] }): ReactNode => {
    menu.groups = groups
    return null
  },
}))

vi.mock("@components/common/link-button", () => ({
  LinkButton: ({ children }: { children: ReactNode }): ReactNode => children,
}))

vi.mock("@mercurjs/dashboard-shared", () => ({
  WidgetZone: ({ children }: { children: ReactNode }): ReactNode => children,
}))

const location: ComponentProps<typeof LocationListItem>["location"] = {
  id: "sloc_1",
  name: "Depo",
  address_id: "laddr_1",
  metadata: null,
  fulfillment_sets: [],
}

const clickDelete = async (): Promise<void> => {
  const action = menu.groups[1]?.actions[0]
  await action?.onClick?.()
}

afterEach(() => {
  cleanup()
  mutate.mockReset()
  mutate.mockImplementation((_variables, callbacks) => settle(callbacks))
  toast.success.mockReset()
  toast.error.mockReset()
  deleteOutcome.error = null
  menu.groups = []
})

describe("location list item delete", () => {
  it("says the location was deleted, not a shipping profile", async () => {
    mutate.mockImplementation((_variables, callbacks) => settle(callbacks))
    render(<LocationListItem location={location} />)

    await clickDelete()

    expect(toast.success).toHaveBeenCalledWith(
      "stockLocations.delete.successToast"
    )
  })

  it("shows a refused delete once as an error toast", async () => {
    deleteOutcome.error = new Error("refused")
    mutate.mockImplementation((_variables, callbacks) => settle(callbacks))
    render(<LocationListItem location={location} />)

    await clickDelete()

    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(toast.error).toHaveBeenCalledWith("refused")
    expect(toast.success).not.toHaveBeenCalled()
  })
})
