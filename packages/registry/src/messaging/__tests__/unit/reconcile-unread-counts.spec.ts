import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

import reconcileUnreadCounts from "../../jobs/reconcile-unread-counts"

type Conversation = {
  id: string
  stored_customer: number
  stored_seller: number
  actual_customer: number
  actual_seller: number
}

const conversationId = (n: number): string => `conv_${String(n).padStart(5, "0")}`

// Answers the job's two statements from an in-memory table: the drift SELECT
// (paged by offset or by "id after") and the per-conversation UPDATE.
const buildContainer = (conversations: Conversation[]) => {
  const byId = new Map(conversations.map((c) => [c.id, c]))
  const logger = { debug: jest.fn(), info: jest.fn(), error: jest.fn() }

  const raw = async (sql: string, params: (string | number)[]) => {
    if (/^\s*UPDATE conversation/.test(sql)) {
      const [customer, seller, id] = params
      const row = byId.get(String(id))
      if (row) {
        row.stored_customer = Number(customer)
        row.stored_seller = Number(seller)
      }
      return { rows: [] }
    }

    const drifted = [...byId.values()]
      .filter(
        (c) =>
          c.stored_customer !== c.actual_customer || c.stored_seller !== c.actual_seller
      )
      .sort((a, b) => a.id.localeCompare(b.id))

    let page: Conversation[]
    if (/c\.id > \?/.test(sql)) {
      const [afterId, limit] = params
      page = drifted.filter((c) => c.id > String(afterId)).slice(0, Number(limit))
    } else {
      const [limit, offset] = params
      page = drifted.slice(Number(offset), Number(offset) + Number(limit))
    }
    return { rows: page.map((c) => ({ ...c })) }
  }

  const container = {
    resolve: (key: string) => {
      if (key === ContainerRegistrationKeys.PG_CONNECTION) {
        return { raw }
      }
      if (key === "logger") {
        return logger
      }
      throw new Error(`unexpected resolve ${key}`)
    },
  } as unknown as MedusaContainer

  return { container, logger }
}

describe("reconcileUnreadCounts", () => {
  it("corrects every drifted conversation, also past the first batch", async () => {
    const conversations: Conversation[] = Array.from({ length: 1200 }, (_, n) => ({
      id: conversationId(n),
      stored_customer: 9,
      stored_seller: 9,
      actual_customer: n % 3,
      actual_seller: n % 2,
    }))
    const { container, logger } = buildContainer(conversations)

    await reconcileUnreadCounts(container)

    const stillDrifted = conversations.filter(
      (c) =>
        c.stored_customer !== c.actual_customer || c.stored_seller !== c.actual_seller
    )
    expect(stillDrifted).toHaveLength(0)
    expect(logger.info).toHaveBeenCalledWith(
      "Messaging: reconcile-unread-counts corrected 1200 conversation(s)"
    )
    expect(logger.error).not.toHaveBeenCalled()
  })

  it("leaves conversations without drift alone", async () => {
    const conversations: Conversation[] = Array.from({ length: 3 }, (_, n) => ({
      id: conversationId(n),
      stored_customer: 1,
      stored_seller: 0,
      actual_customer: 1,
      actual_seller: 0,
    }))
    const { container, logger } = buildContainer(conversations)

    await reconcileUnreadCounts(container)

    expect(logger.debug).toHaveBeenCalledWith(
      "Messaging: reconcile-unread-counts — no drift detected"
    )
    expect(logger.info).not.toHaveBeenCalled()
  })
})
