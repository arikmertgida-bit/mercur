import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { MESSAGING_MODULE } from "../../../modules/messaging"
import type MessagingModuleService from "../../../modules/messaging/service"
import { anonymizeConversationMessages } from "../utils/conversation-anonymization"

type AnonymizeBatchInput = {
  conversation_ids: string[]
  actor_type: "customer" | "seller"
  batch_size?: number
}

export const anonymizeMessagesBatchStep = createStep(
  "anonymize-messages-batch",
  async (input: AnonymizeBatchInput, { container }) => {
    const service = container.resolve<MessagingModuleService>(MESSAGING_MODULE)
    const totalAnonymized = await anonymizeConversationMessages(service, {
      conversation_ids: input.conversation_ids,
      actor_type: input.actor_type,
      batch_size: input.batch_size ?? 500,
    })

    return new StepResponse(
      { anonymized_count: totalAnonymized },
      { conversation_ids: input.conversation_ids, actor_type: input.actor_type, count: totalAnonymized }
    )
  },
  async (compensationData, { container }) => {
    if (!compensationData) return
    // Message body anonymization is irreversible — original content is lost.
    // Log for auditability so operators know a partial rollback occurred.
    const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
    logger.warn(
      `Messaging: anonymize-messages-batch compensation triggered for ${compensationData.count} messages ` +
      `in conversations [${compensationData.conversation_ids.join(", ")}]. ` +
      `Message bodies cannot be restored — they were replaced with "[Message removed]".`
    )
  }
)
