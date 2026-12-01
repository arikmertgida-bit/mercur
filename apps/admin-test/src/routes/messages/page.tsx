import { useQuery, type UseQueryResult } from "@tanstack/react-query"
import { Heading } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import {
  resolveSupportSession,
  type SupportSession,
} from "../../lib/messenger/support-identity"
import { MessengerAdminProvider } from "../../providers/messenger-provider/MessengerAdminProvider"
import { MessengerAdminInbox } from "./components/MessengerAdminInbox"
import { MessagesIcon } from "./components/MessagesIcon"

export const config = {
  label: "domain",
  translationNs: "messages",
  icon: MessagesIcon,
  rank: 90,
  permissions: ["messages:edit"],
}

export const handle = {
  permissions: "messages:edit",
}

function useSupportSession(): UseQueryResult<SupportSession, Error> {
  return useQuery({
    queryKey: ["admin-support-session"],
    queryFn: () => resolveSupportSession(),
    staleTime: 60_000,
    retry: false,
  })
}

export default function MessagesPage(): React.JSX.Element {
  const { t } = useTranslation()
  const { data, isLoading } = useSupportSession()
  const identity = data?.identity ?? null

  return (
    <div className="flex flex-col overflow-hidden px-6 pt-6 pb-0 h-[calc(100vh-57px)]">
      <Heading className="mb-4 flex-shrink-0">{t("messages.domain")}</Heading>
      <div className="flex-1 min-h-0 overflow-hidden pb-6">
        {isLoading ? (
          <div className="flex h-full items-center justify-center text-ui-fg-muted text-sm">
            <div className="w-6 h-6 border-2 border-ui-border-interactive border-t-transparent rounded-full animate-spin" />
          </div>
        ) : identity ? (
          <MessengerAdminProvider identity={identity}>
            <MessengerAdminInbox adminId={identity.supportId} />
          </MessengerAdminProvider>
        ) : (
          <div className="flex h-full items-center justify-center text-ui-fg-muted text-sm">
            {t("messages.failedToGetUserInfo")}
          </div>
        )}
      </div>
    </div>
  )
}
