import { useEffect, useState } from "react"
import { z } from "zod"
import { parseImagePosition, type ImagePosition } from "@mercurjs/dashboard-shared/image-position"
import { client } from "../lib/client"

interface CustomerAvatarInfo {
  avatarUrl: string | null
  avatarPosition: ImagePosition | null
}

const CustomerAvatarResponseSchema = z.object({
  avatar_url: z.string().nullable().optional(),
  avatar_position: z.object({ x: z.number(), y: z.number() }).nullable().optional().catch(null),
})

/**
 * Module-level cache — persists across component mounts/unmounts within the session.
 * Prevents duplicate API calls when multiple thread items request the same customer.
 */
const avatarCache = new Map<string, CustomerAvatarInfo>()
const inFlight = new Map<string, Promise<CustomerAvatarInfo>>()

const EMPTY: CustomerAvatarInfo = { avatarUrl: null, avatarPosition: null }

function fetchCustomerAvatar(customerId: string): Promise<CustomerAvatarInfo> {
  const cached = avatarCache.get(customerId)
  if (cached) return Promise.resolve(cached)

  const pending = inFlight.get(customerId)
  if (pending) return pending

  const promise = client.vendor.customers.$id.avatar
    .query({ $id: customerId })
    .then((raw) => {
      const parsed = CustomerAvatarResponseSchema.safeParse(raw)
      const result: CustomerAvatarInfo = {
        avatarUrl: parsed.success ? (parsed.data.avatar_url ?? null) : null,
        avatarPosition: parsed.success ? parseImagePosition(parsed.data.avatar_position) : null,
      }
      avatarCache.set(customerId, result)
      return result
    })
    .catch(() => {
      avatarCache.set(customerId, EMPTY)
      return EMPTY
    })
    .finally(() => {
      inFlight.delete(customerId)
    })

  inFlight.set(customerId, promise)
  return promise
}

/**
 * Fetches a customer's avatar URL by their customer ID (cus_...).
 * Returns immediately from cache if available; otherwise fetches once and caches.
 */
export function useCustomerAvatar(customerId: string | undefined): CustomerAvatarInfo {
  const [loaded, setLoaded] = useState<{ customerId: string; info: CustomerAvatarInfo } | null>(null)
  const avatarCustomerId = customerId?.startsWith("cus_") ? customerId : null

  useEffect((): (() => void) | undefined => {
    if (!avatarCustomerId || avatarCache.has(avatarCustomerId)) return undefined

    let cancelled = false
    fetchCustomerAvatar(avatarCustomerId)
      .then((info): void => {
        if (!cancelled) setLoaded({ customerId: avatarCustomerId, info })
      })
      .catch((): void => {
        if (!cancelled) setLoaded({ customerId: avatarCustomerId, info: EMPTY })
      })
    return (): void => {
      cancelled = true
    }
  }, [avatarCustomerId])

  if (!avatarCustomerId) return EMPTY
  const cached = avatarCache.get(avatarCustomerId)
  if (cached) return cached
  return loaded?.customerId === avatarCustomerId ? loaded.info : EMPTY
}
