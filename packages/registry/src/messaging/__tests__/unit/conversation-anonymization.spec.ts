import {
  anonymizeConversationMessages,
  assignConversationParty,
  listConversationIds,
  REMOVED_MESSAGE_BODY,
  type AnonymizationService,
} from "../../workflows/messaging/utils/conversation-anonymization"

type Conversation = { id: string; buyer_id: string; seller_id: string }
type Message = { id: string; conversation_id: string; sender_type: string; body: string }
type IdFilter = { $gt: string }
type ListConfig = { take?: number; skip?: number; order?: { id?: "ASC" | "DESC" } }

const pad = (n: number): string => String(n).padStart(5, "0")

const matches = <TRow extends { id: string }>(
  row: TRow,
  filter: Record<string, string | IdFilter | undefined>
): boolean =>
  Object.entries(filter).every(([key, expected]) => {
    if (expected === undefined) {
      return true
    }
    const value = row[key as keyof TRow]
    if (typeof expected === "object") {
      return String(value) > expected.$gt
    }
    return value === expected
  })

// Rows come back in insertion order unless an id order is asked for; ids are
// inserted out of order so a walk that relies on order must ask for one.
const page = <TRow extends { id: string }>(rows: TRow[], config: ListConfig): TRow[] => {
  const ordered = config.order?.id
    ? [...rows].sort((a, b) => a.id.localeCompare(b.id))
    : rows
  const skip = config.skip ?? 0
  return ordered.slice(skip, skip + (config.take ?? ordered.length))
}

const toList = <TRow>(data: TRow | TRow[]): TRow[] => (Array.isArray(data) ? data : [data])

const buildService = (
  conversations: Conversation[],
  messages: Message[],
  options: { failUpdateOf?: string } = {}
) => {
  const calls = { updateMessages: 0, updateConversations: 0 }

  const service = {
    listConversations: async (filter: Record<string, string | IdFilter>, config: ListConfig) =>
      page(
        conversations.filter((c) => matches(c, filter)),
        config
      ).map((c) => ({ id: c.id })),
    updateConversations: async (data: Partial<Conversation> | Partial<Conversation>[]) => {
      calls.updateConversations += 1
      toList(data).forEach((update) => {
        const row = conversations.find((c) => c.id === update.id)
        if (row) {
          Object.assign(row, update)
        }
      })
      return data
    },
    listMessages: async (filter: Record<string, string | IdFilter>, config: ListConfig) =>
      page(
        messages.filter((m) => matches(m, filter)),
        config
      ).map((m) => ({ ...m })),
    updateMessages: async (data: Partial<Message> | Partial<Message>[]) => {
      calls.updateMessages += 1
      toList(data).forEach((update) => {
        if (update.id === options.failUpdateOf) {
          throw new Error(`update failed for ${update.id}`)
        }
        const row = messages.find((m) => m.id === update.id)
        if (row) {
          Object.assign(row, update)
        }
      })
      return data
    },
  } as unknown as AnonymizationService

  return { service, calls }
}

// Ids interleaved: the even ones first, then the odd ones.
const interleaved = (count: number): number[] => [
  ...Array.from({ length: Math.ceil(count / 2) }, (_, i) => i * 2),
  ...Array.from({ length: Math.floor(count / 2) }, (_, i) => i * 2 + 1),
]

describe("conversation anonymization", () => {
  it("lists every conversation of the party across pages, and only those", async () => {
    const conversations: Conversation[] = interleaved(250).map((n) => ({
      id: `conv_${pad(n)}`,
      buyer_id: n % 5 === 0 ? "cus_other" : "cus_1",
      seller_id: "sel_1",
    }))
    const { service } = buildService(conversations, [])

    const ids = await listConversationIds(service, { buyer_id: "cus_1" }, 100)

    const expected = conversations.filter((c) => c.buyer_id === "cus_1").map((c) => c.id)
    expect([...ids].sort()).toEqual([...expected].sort())
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("assigns the party to every given conversation", async () => {
    const conversations: Conversation[] = [0, 1, 2].map((n) => ({
      id: `conv_${pad(n)}`,
      buyer_id: "cus_1",
      seller_id: "sel_1",
    }))
    const { service } = buildService(conversations, [])

    await assignConversationParty(service, ["conv_00000", "conv_00002"], {
      seller_id: "deleted_sel_1",
    })

    expect(conversations.map((c) => c.seller_id)).toEqual([
      "deleted_sel_1",
      "sel_1",
      "deleted_sel_1",
    ])
  })

  it("replaces every body the actor sent in the given conversations, and nothing else", async () => {
    const messages: Message[] = interleaved(1300).map((n) => ({
      id: `msg_${pad(n)}`,
      conversation_id: n % 4 === 3 ? "conv_untouched" : `conv_${n % 2}`,
      sender_type: n % 3 === 0 ? "seller" : "customer",
      body: `hello ${n}`,
    }))
    const { service } = buildService([], messages)

    const count = await anonymizeConversationMessages(service, {
      conversation_ids: ["conv_0", "conv_1"],
      actor_type: "customer",
      batch_size: 500,
    })

    const target = (m: Message): boolean =>
      m.conversation_id !== "conv_untouched" && m.sender_type === "customer"
    expect(messages.filter(target).every((m) => m.body === REMOVED_MESSAGE_BODY)).toBe(true)
    expect(messages.filter((m) => !target(m)).every((m) => m.body.startsWith("hello "))).toBe(
      true
    )
    expect(count).toBe(messages.filter(target).length)
  })

  it("rejects with the update error", async () => {
    const messages: Message[] = [0, 1, 2].map((n) => ({
      id: `msg_${pad(n)}`,
      conversation_id: "conv_0",
      sender_type: "customer",
      body: `hello ${n}`,
    }))
    const { service } = buildService([], messages, { failUpdateOf: "msg_00001" })

    await expect(
      anonymizeConversationMessages(service, {
        conversation_ids: ["conv_0"],
        actor_type: "customer",
        batch_size: 500,
      })
    ).rejects.toThrow("update failed for msg_00001")
  })
})
