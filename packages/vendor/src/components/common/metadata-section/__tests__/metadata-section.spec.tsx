// @vitest-environment jsdom
import { TooltipProvider } from "@medusajs/ui"
import type { PermissionMap } from "@mercurjs/dashboard-sdk"
import { PermissionsProvider } from "@mercurjs/dashboard-shared"
import { cleanup, render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it } from "vitest"

import { SingleColumnPage } from "../../../layout/pages"

const renderPage = (permissions: PermissionMap) =>
  render(
    <MemoryRouter>
      <TooltipProvider>
        <PermissionsProvider permissions={permissions}>
          <SingleColumnPage
            data={{ metadata: { color: "red" } }}
            showMetadata
            metadataPermission="reservations:edit"
          >
            <span />
          </SingleColumnPage>
        </PermissionsProvider>
      </TooltipProvider>
    </MemoryRouter>
  )

describe("metadata section", () => {
  afterEach(cleanup)

  it("links an editor to the metadata form", () => {
    renderPage({ reservations: "edit" })
    expect(
      screen.getByRole("link", { name: "metadata.edit.header" }).getAttribute("href")
    ).toBe("/metadata/edit")
  })

  it("has no link for a viewer, who would only reach the access denied page", () => {
    renderPage({ reservations: "view" })
    expect(screen.queryByRole("link")).toBeNull()
    expect(screen.getByRole("button").hasAttribute("disabled")).toBe(true)
  })
})
