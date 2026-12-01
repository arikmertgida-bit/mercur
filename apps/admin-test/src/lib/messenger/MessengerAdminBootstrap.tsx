import { useEffect, useRef, useState, type ReactNode } from "react"
import { toast } from "@medusajs/ui"
import i18next from "i18next"
import { ClientError } from "@mercurjs/client"
import { clearMessengerAuthToken } from "./auth-token"
import { resolveSupportSession, type SupportIdentity } from "./support-identity"
import { MessengerAdminProvider } from "../../providers/messenger-provider/MessengerAdminProvider"
import { useMessengerAdmin } from "../../providers/messenger-provider/messenger-admin-context"

/** While logged out, poll fast so a fresh login is picked up in seconds. */
const FAST_POLL_INTERVAL_MS = 2_000
const FAST_POLL_MAX_ATTEMPTS = 30
/** Once resolved, fall back to an infrequent background re-check. */
const IDLE_POLL_INTERVAL_MS = 60_000

/**
 * Routes reachable with zero session cookie — polling `/admin/users/me` here
 * can never succeed and only spams the console with 401s. Mirrors vendor's
 * identical `UNAUTHENTICATED_ROUTES` guard in `MessengerVendorBootstrap.tsx`.
 */
const UNAUTHENTICATED_ROUTES = ["/login", "/reset-password", "/invite"]

function isOnUnauthenticatedRoute(): boolean {
  return UNAUTHENTICATED_ROUTES.includes(window.location.pathname)
}

/**
 * Resolves the support identity of the current admin session, or null when
 * the user may not use the support inbox (nothing is requested for them).
 * Re-checks on window focus, fast (every 2s, capped) while unresolved so a
 * fresh login is picked up without a full page reload, and infrequently
 * once resolved as a background safety net.
 */
function useSupportIdentity(): SupportIdentity | null {
  const [identity, setIdentity] = useState<SupportIdentity | null>(null)
  const identityRef = useRef<SupportIdentity | null>(null)

  useEffect(() => {
    let cancelled = false
    let pollTimer: ReturnType<typeof setInterval> | null = null
    let fastAttempts = 0

    const startPolling = (intervalMs: number): void => {
      if (pollTimer) clearInterval(pollTimer)
      pollTimer = setInterval(() => {
        void resolveIdentity()
      }, intervalMs)
    }

    const apply = (next: SupportIdentity | null): void => {
      if (!next) {
        clearMessengerAuthToken()
      }
      identityRef.current = next
      setIdentity(next)
    }

    const resolveIdentity = async (): Promise<void> => {
      if (isOnUnauthenticatedRoute()) {
        return
      }
      try {
        const session = await resolveSupportSession(identityRef.current)
        if (!cancelled) {
          apply(session.identity)
          startPolling(IDLE_POLL_INTERVAL_MS)
        }
      } catch (error) {
        // A dropped connection says nothing about the session.
        if (!cancelled && error instanceof ClientError && error.status === 401) {
          apply(null)
        }
      } finally {
        fastAttempts++
        if (!cancelled && fastAttempts >= FAST_POLL_MAX_ATTEMPTS) {
          startPolling(IDLE_POLL_INTERVAL_MS)
        }
      }
    }

    void resolveIdentity()
    window.addEventListener("focus", resolveIdentity)
    startPolling(FAST_POLL_INTERVAL_MS)

    return (): void => {
      cancelled = true
      window.removeEventListener("focus", resolveIdentity)
      if (pollTimer) clearInterval(pollTimer)
    }
  }, [])

  return identity
}

/**
 * Shows an in-app toast for new messages while the admin is anywhere other
 * than the Messages page — native Notification API (used inside
 * MessengerAdminProvider) already covers the "tab not visible" case, this
 * covers "tab visible, different page".
 */
function MessengerGlobalNotifier(): null {
  const { unreadCount, conversations } = useMessengerAdmin()
  const prevCountRef = useRef<number | null>(null)

  useEffect(() => {
    if (prevCountRef.current === null) {
      prevCountRef.current = unreadCount
      return
    }
    const increased = unreadCount > prevCountRef.current
    prevCountRef.current = unreadCount
    if (!increased) return

    const isMessagesRoute = window.location.pathname.endsWith("/messages")
    if (isMessagesRoute) return

    const latestConversation = conversations[0]
    const latestMessage = latestConversation?.messages?.[0]
    const preview =
      latestMessage?.messageType === "IMAGE"
        ? i18next.t("messenger.sentImage")
        : (latestMessage?.content ?? i18next.t("messenger.newMessageBody"))

    toast.info(i18next.t("messenger.newMessage"), { description: preview })
  }, [unreadCount, conversations])

  return null
}

interface MessengerAdminBootstrapProps {
  children: ReactNode
}

/**
 * Wraps the whole admin app so the messenger socket connection and unread
 * count stay live regardless of which page is open — not just on /messages.
 * Mounted once in main.tsx, outside <App/>'s own QueryClientProvider, so
 * this deliberately avoids react-query (would create a second QueryClient).
 */
export function MessengerAdminBootstrap({ children }: MessengerAdminBootstrapProps): React.JSX.Element {
  const identity = useSupportIdentity()

  return (
    <MessengerAdminProvider identity={identity}>
      <MessengerGlobalNotifier />
      {children}
    </MessengerAdminProvider>
  )
}
