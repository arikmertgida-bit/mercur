import {
  forEachInSequence,
  STEP,
  walkKeysetPages,
} from "@mercurjs/core/utils/sequential"

import type MessagingModuleService from "../../../modules/messaging/service"

export type AnonymizationService = Pick<
  MessagingModuleService,
  "listConversations" | "updateConversations" | "listMessages" | "updateMessages"
>

export type ConversationParty = { buyer_id: string } | { seller_id: string }

export const REMOVED_MESSAGE_BODY = "[Message removed]"

const afterIdFilter = (afterId: string | null) =>
  afterId === null ? {} : { id: { $gt: afterId } }

export async function listConversationIds(
  service: AnonymizationService,
  party: ConversationParty,
  pageSize: number
): Promise<string[]> {
  const allIds: string[] = []

  await walkKeysetPages(
    pageSize,
    (afterId) =>
      service.listConversations(
        { ...party, ...afterIdFilter(afterId) },
        { take: pageSize, select: ["id"], order: { id: "ASC" } }
      ),
    async (conversations) => {
      allIds.push(...conversations.map((c) => c.id))
      return STEP.continue
    }
  )

  return allIds
}

export async function assignConversationParty(
  service: AnonymizationService,
  conversationIds: string[],
  party: ConversationParty
): Promise<void> {
  if (!conversationIds.length) {
    return
  }
  await service.updateConversations(conversationIds.map((id) => ({ id, ...party })))
}

export async function anonymizeConversationMessages(
  service: AnonymizationService,
  input: {
    conversation_ids: string[]
    actor_type: "customer" | "seller"
    batch_size: number
  }
): Promise<number> {
  let totalAnonymized = 0

  await forEachInSequence(input.conversation_ids, async (conversationId) => {
    await walkKeysetPages(
      input.batch_size,
      (afterId) =>
        service.listMessages(
          {
            conversation_id: conversationId,
            sender_type: input.actor_type,
            ...afterIdFilter(afterId),
          },
          { take: input.batch_size, order: { id: "ASC" } }
        ),
      async (messages) => {
        await service.updateMessages(
          messages.map((m) => ({ id: m.id, body: REMOVED_MESSAGE_BODY }))
        )
        totalAnonymized += messages.length
        return STEP.continue
      }
    )
    return STEP.continue
  })

  return totalAnonymized
}
