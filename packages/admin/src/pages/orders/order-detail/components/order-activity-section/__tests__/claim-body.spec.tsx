// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { ComponentProps, ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { ClaimBody } from "../claim-body"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string): string => key }),
}))

vi.mock("@mercurjs/dashboard-shared", () => ({
  PermissionAction: ({ children }: { children: ReactNode }): ReactNode =>
    children,
}))

vi.mock("../../../../../../hooks/api/claims", () => ({
  useCancelClaim: () => ({ mutateAsync: vi.fn() }),
}))

const claim = (canceledAt: string | null): ComponentProps<typeof ClaimBody>["claim"] => ({
  id: "claim_01TEST",
  order_id: "order_01TEST",
  additional_items: [],
  canceled_at: canceledAt,
})

describe("ClaimBody", () => {
  afterEach(() => {
    cleanup()
  })

  it("offers cancel on an open claim", () => {
    render(<ClaimBody claim={claim(null)} />)

    expect(screen.queryByRole("button", { name: "actions.cancel" })).not.toBeNull()
  })

  it("hides cancel on a canceled claim", () => {
    render(<ClaimBody claim={claim("2026-12-02T10:00:00Z")} />)

    expect(screen.queryByRole("button", { name: "actions.cancel" })).toBeNull()
  })
})
