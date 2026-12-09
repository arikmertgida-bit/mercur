// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ChatHeader } from "../ChatHeader"

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

afterEach(cleanup)

const renderHeader = (otherParticipantType: string, otherName: string) =>
  render(
    <ChatHeader
      context={null}
      otherName={otherName}
      otherParticipantType={otherParticipantType}
      participantCount={2}
      customerAvatarUrl={null}
      customerAvatarPosition={null}
      onBack={() => {}}
      onClose={() => {}}
    />
  )

describe("ChatHeader", () => {
  it("names the support team once", () => {
    const { container } = renderHeader("ADMIN", "Destek Ekibi")
    expect(screen.getAllByText("Destek Ekibi")).toHaveLength(1)
    expect(container.querySelectorAll("p")).toHaveLength(1)
  })

  it("keeps the context line for a customer chat", () => {
    renderHeader("CUSTOMER", "Ayşe")
    expect(screen.getByText("Ayşe")).toBeTruthy()
    expect(screen.getByText(/messages\.participant/)).toBeTruthy()
  })
})
