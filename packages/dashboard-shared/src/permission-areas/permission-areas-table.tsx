import { Checkbox, Table, Text } from "@medusajs/ui"
import type {
  MemberAreaPermissions,
  PermissionRight,
} from "@mercurjs/types/permissions"
import type { ReactElement } from "react"
import { useTranslation } from "react-i18next"

import { RTL_TABLE_CLASSNAME } from "../lib/rtl-table"
import { formatNameList } from "../permissions/permission-description"
import {
  PERMISSION_AREA_COLUMNS,
  isRightAvailable,
  isRightChecked,
  isRightLocked,
  requiredRights,
  toggleAreaRight,
  type PermissionArea,
} from "./permission-areas"

export const PERMISSION_RIGHT_LABEL_KEYS: Record<PermissionRight, string> = {
  view: "users.permissions.rights.view",
  edit: "users.permissions.rights.edit",
  manage: "users.permissions.rights.manage",
}

/** Where a panel keeps the names of its areas, unless it says otherwise. */
export const DEFAULT_AREA_LABEL_PREFIX = "users.permissions.areas"

export type PermissionAreasTableProps = {
  areas: PermissionArea[]
  value: MemberAreaPermissions
  /** Left out, the table only shows the boxes. */
  onChange?: (value: MemberAreaPermissions) => void
  /** Administration: every box checked and locked. */
  disabled?: boolean
  areaLabelPrefix?: string
}

export const PermissionAreasTable = ({
  areas,
  value,
  onChange,
  disabled = false,
  areaLabelPrefix = DEFAULT_AREA_LABEL_PREFIX,
}: PermissionAreasTableProps): ReactElement => {
  const { t, i18n } = useTranslation()
  const readOnly = !onChange
  const required = requiredRights(value, areas)
  const labelOf = (id: string): string => t(`${areaLabelPrefix}.${id}`)

  return (
    <div className="shadow-elevation-card-rest bg-ui-bg-base overflow-x-auto rounded-lg">
      <Table className={RTL_TABLE_CLASSNAME} data-testid="member-permissions-table">
        <Table.Header>
          <Table.Row>
            <Table.HeaderCell className="text-start">
              {t("users.permissions.area")}
            </Table.HeaderCell>
            {PERMISSION_AREA_COLUMNS.map((column) => (
              <Table.HeaderCell
                key={column}
                className="w-px whitespace-nowrap text-center"
              >
                {t(PERMISSION_RIGHT_LABEL_KEYS[column])}
              </Table.HeaderCell>
            ))}
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {areas.map((area) => {
            const label = labelOf(area.id)
            const requiredBy = required.get(area.id)?.requiredBy ?? []

            return (
              <Table.Row
                key={area.id}
                data-testid={`member-permissions-row-${area.id}`}
              >
                <Table.Cell className="py-2">
                  <Text size="small" leading="compact" weight="plus">
                    {label}
                  </Text>
                  {requiredBy.length > 0 && !disabled && !readOnly && (
                    <Text
                      size="xsmall"
                      className="text-ui-fg-subtle"
                      data-testid={`member-permissions-row-${area.id}-required`}
                    >
                      {t("users.permissions.requiredBy", {
                        areas: formatNameList(
                          requiredBy.map(labelOf),
                          i18n.language
                        ),
                      })}
                    </Text>
                  )}
                </Table.Cell>
                {PERMISSION_AREA_COLUMNS.map((column) => {
                  if (!isRightAvailable(area, column)) {
                    return (
                      <Table.Cell key={column} className="text-center">
                        <span aria-hidden className="text-ui-fg-muted">
                          –
                        </span>
                      </Table.Cell>
                    )
                  }

                  const locked =
                    readOnly || disabled || isRightLocked(required, area.id, column)

                  return (
                    <Table.Cell key={column} className="text-center">
                      <div className="flex justify-center">
                        <Checkbox
                          checked={disabled || isRightChecked(value, area.id, column)}
                          disabled={locked}
                          aria-label={`${label}: ${t(PERMISSION_RIGHT_LABEL_KEYS[column])}`}
                          data-testid={`member-permissions-row-${area.id}-${column}`}
                          onCheckedChange={(checked) =>
                            onChange?.(
                              toggleAreaRight(
                                value,
                                areas,
                                area.id,
                                column,
                                checked === true
                              )
                            )
                          }
                        />
                      </div>
                    </Table.Cell>
                  )
                })}
              </Table.Row>
            )
          })}
        </Table.Body>
      </Table>
    </div>
  )
}
