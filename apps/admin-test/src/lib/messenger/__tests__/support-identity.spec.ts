// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest"

const me = vi.fn()
const support = vi.fn()

vi.mock("../../client", () => ({
  client: {
    admin: {
      users: { me: { query: (input: object) => me(input) } },
      custom: { vendorSupportConversations: { query: () => support() } },
    },
  },
}))

// The panel package needs the dashboard build plugin to load.
vi.mock("@mercurjs/dashboard-shared", () => ({
  permissionMapAllows: (map: Record<string, string> | null | undefined): boolean =>
    !map || map.messages === "edit",
}))

import {
  clearMessengerAuthToken,
  isMessengerTokenOwnedBy,
  setMessengerAuthToken,
} from "../auth-token"
import { resolveSupportSession } from "../support-identity"

beforeEach(() => {
  me.mockReset()
  support.mockReset()
  support.mockResolvedValue({ adminUserId: "user_founder" })
  window.localStorage.clear()
})

describe("support identity", () => {
  it("answers as the founder for whoever holds the messages right", async () => {
    me.mockResolvedValue({ user: { id: "user_support", permissions: { messages: "edit" } } })
    expect(await resolveSupportSession()).toEqual({
      userId: "user_support",
      identity: { userId: "user_support", supportId: "user_founder" },
    })
  })

  it("asks the messenger routes nothing without the right", async () => {
    me.mockResolvedValue({ user: { id: "user_accounting", permissions: { orders: "view" } } })
    expect(await resolveSupportSession()).toEqual({ userId: "user_accounting", identity: null })
    expect(support).not.toHaveBeenCalled()
  })

  it("keeps the known identity of the same user and drops another user's", async () => {
    const known = { userId: "user_support", supportId: "user_founder" }
    me.mockResolvedValue({ user: { id: "user_support", permissions: { messages: "edit" } } })
    expect((await resolveSupportSession(known)).identity).toBe(known)
    expect(support).not.toHaveBeenCalled()

    me.mockResolvedValue({ user: { id: "user_other", permissions: { messages: "edit" } } })
    expect((await resolveSupportSession(known)).identity?.userId).toBe("user_other")
  })
})

describe("stored messenger token", () => {
  it("belongs to the user it was issued to", () => {
    setMessengerAuthToken("token", "user_founder")
    expect(isMessengerTokenOwnedBy("user_founder")).toBe(true)
    expect(isMessengerTokenOwnedBy("user_support")).toBe(false)
    clearMessengerAuthToken()
    expect(isMessengerTokenOwnedBy("user_founder")).toBe(false)
  })
})
