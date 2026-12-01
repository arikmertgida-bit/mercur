import { Badge } from "@medusajs/ui"
import { PermissionGrantCell } from "@mercurjs/dashboard-shared"
import type { ReactElement } from "react"
import { useTranslation } from "react-i18next"

import { useAdminGrants, useAdminPermissionAreas } from "../../../hooks/api/admin-team"
import { ADMIN_ROLE_LABEL_KEYS, adminGrants } from "./admin-grants"

type AdminGrantCellProps = {
  /** An admin user, or a pending invite. */
  userId?: string
  inviteId?: string
  /** The cell is drawn inside a link, so it must hold no control of its own. */
  insideLink?: boolean
}

/** The founder badge, or the role with a "Custom" badge. */
export const AdminGrantCell = ({
  userId,
  inviteId,
  insideLink,
}: AdminGrantCellProps): ReactElement | null => {
  const { t } = useTranslation()
  const { data } = useAdminGrants()
  const { data: table } = useAdminPermissionAreas()

  if (!data) {
    return null
  }

  if (userId && userId === data.founder_user_id) {
    return (
      <div className="flex size-full items-center">
        <Badge size="2xsmall" color="green" data-testid="admin-grant-founder">
          {t("users.founder")}
        </Badge>
      </div>
    )
  }

  const grant = data.grants.find(({ user_id, invite_id }) =>
    userId ? user_id === userId : invite_id === inviteId
  )
  const labelKey = grant && ADMIN_ROLE_LABEL_KEYS[grant.role_id]

  return (
    <PermissionGrantCell
      roleId={grant?.role_id ?? ""}
      roleLabel={labelKey ? t(labelKey) : null}
      customPermissions={grant?.permissions}
      areas={table?.areas ?? []}
      grants={adminGrants}
      insideLink={insideLink}
      testId={`admin-grant-${userId ?? inviteId}`}
    />
  )
}
