import { Badge, Tooltip } from "@medusajs/ui"
import type { MemberAreaPermissions } from "@mercurjs/types/permissions"
import type { ReactElement } from "react"
import { useTranslation } from "react-i18next"

import { formatNameList } from "../permissions/permission-description"
import type { PermissionArea, RoleGrants } from "./permission-areas"
import {
  DEFAULT_AREA_LABEL_PREFIX,
  PERMISSION_RIGHT_LABEL_KEYS,
} from "./permission-areas-table"

export type PermissionGrantCellProps = {
  roleId: string
  /** The translated role name; nothing is named when it is null. */
  roleLabel: string | null
  customPermissions: MemberAreaPermissions | null | undefined
  areas: PermissionArea[]
  grants: RoleGrants
  testId: string
  areaLabelPrefix?: string
  /** Inside a link a button would be a control within a control. */
  insideLink?: boolean
}

/** Role label, plus a "Custom" badge listing the checked areas. */
export const PermissionGrantCell = ({
  roleId,
  roleLabel,
  customPermissions,
  areas,
  grants,
  testId,
  areaLabelPrefix = DEFAULT_AREA_LABEL_PREFIX,
  insideLink = false,
}: PermissionGrantCellProps): ReactElement => {
  const { t, i18n } = useTranslation()
  const custom =
    !!customPermissions &&
    !grants.isAdministrationRole(roleId) &&
    Object.keys(customPermissions).length > 0

  const summary = custom
    ? areas
        .filter((area) => customPermissions[area.id])
        .map((area) =>
          t("users.permissions.summaryItem", {
            area: t(`${areaLabelPrefix}.${area.id}`),
            right: t(PERMISSION_RIGHT_LABEL_KEYS[customPermissions[area.id]]),
          })
        )
    : []

  const summaryLabel = `${t("users.permissions.custom")}: ${formatNameList(summary, i18n.language)}`
  const badge = (
    <Badge size="2xsmall" color="blue">
      {t("users.permissions.custom")}
    </Badge>
  )

  return (
    <div
      className="flex size-full items-center gap-x-2 overflow-hidden"
      data-testid={testId}
    >
      <span className="truncate">{roleLabel ?? "-"}</span>
      {custom && (
        <Tooltip
          content={
            <ul className="flex flex-col gap-y-0.5">
              {summary.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          }
        >
          {insideLink ? (
            <span data-testid={`${testId}-custom`}>
              <span aria-hidden>{badge}</span>
              <span className="sr-only">{summaryLabel}</span>
            </span>
          ) : (
            <button
              type="button"
              className="focus-visible:shadow-borders-focus rounded-md outline-none"
              aria-label={summaryLabel}
              data-testid={`${testId}-custom`}
            >
              {badge}
            </button>
          )}
        </Tooltip>
      )}
    </div>
  )
}
