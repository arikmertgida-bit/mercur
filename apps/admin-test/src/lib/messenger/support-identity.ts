import { permissionMapAllows } from "@mercurjs/dashboard-shared"
import { z } from "zod"

import { client } from "../client"

/**
 * Whoever holds the messages right answers as the platform's one support
 * identity (the founder's), so the sender of a message is never the signed-in
 * user's own id.
 */
export type SupportIdentity = { userId: string; supportId: string }

const MeSchema = z.object({
  user: z.object({
    id: z.string(),
    permissions: z
      .record(z.string(), z.enum(["view", "edit", "manage"]))
      .nullish(),
  }),
})

const SupportSchema = z.object({ adminUserId: z.string() })

export type SupportSession = {
  userId: string
  /** Null when the user may not read the support inbox. */
  identity: SupportIdentity | null
}

/**
 * Reads the signed-in user, and the support identity only if they may use it:
 * the messenger routes would answer 403 to anyone else.
 */
export async function resolveSupportSession(
  known: SupportIdentity | null = null
): Promise<SupportSession> {
  const { user } = MeSchema.parse(
    await client.admin.users.me.query({ fields: "id,+permissions" })
  )

  if (!permissionMapAllows(user.permissions, "messages:edit")) {
    return { userId: user.id, identity: null }
  }
  if (known?.userId === user.id) {
    return { userId: user.id, identity: known }
  }

  const { adminUserId } = SupportSchema.parse(
    await client.admin.custom.vendorSupportConversations.query()
  )
  return {
    userId: user.id,
    identity: { userId: user.id, supportId: adminUserId },
  }
}
