export const KAYI_MESSENGER_AUTH_TOKEN_KEY = "kayi_messenger_auth_token" as const
const MESSENGER_AUTH_OWNER_KEY = "kayi_messenger_auth_owner"

import { z } from "zod"

const ExpPayloadSchema = z.object({
  exp: z.number().optional(),
})

export function isTokenExpired(token: string | null): boolean {
  if (!token) return true
  try {
    const parts = token.split(".")
    if (parts.length !== 3) return true
    const payloadPart = parts[1]
    if (!payloadPart) return true
    const base64 = payloadPart.replace(/-/g, "+").replace(/_/g, "/")
    const raw = window.atob(base64)
    const parsed = ExpPayloadSchema.safeParse(JSON.parse(raw))
    if (!parsed.success) return true
    const exp = parsed.data.exp
    if (exp === undefined) return false
    const nowSeconds = Math.floor(Date.now() / 1000)
    return exp - nowSeconds < 60
  } catch {
    return true
  }
}

export function getMessengerAuthToken(): string | null {
  const messengerToken = window.localStorage.getItem(KAYI_MESSENGER_AUTH_TOKEN_KEY)
  if (!messengerToken) {
    return null
  }
  if (isTokenExpired(messengerToken)) {
    window.localStorage.removeItem(KAYI_MESSENGER_AUTH_TOKEN_KEY)
    return null
  }
  return messengerToken
}

/**
 * Every token carries the shared support identity, so whose rights it was
 * signed with is kept next to it: the next user of this browser must not
 * inherit the founder's moderation right.
 */
export function setMessengerAuthToken(token: string, ownerUserId: string): void {
  window.localStorage.setItem(KAYI_MESSENGER_AUTH_TOKEN_KEY, token)
  window.localStorage.setItem(MESSENGER_AUTH_OWNER_KEY, ownerUserId)
}

export function isMessengerTokenOwnedBy(userId: string): boolean {
  return window.localStorage.getItem(MESSENGER_AUTH_OWNER_KEY) === userId
}

export function clearMessengerAuthToken(): void {
  window.localStorage.removeItem(KAYI_MESSENGER_AUTH_TOKEN_KEY)
  window.localStorage.removeItem(MESSENGER_AUTH_OWNER_KEY)
}
