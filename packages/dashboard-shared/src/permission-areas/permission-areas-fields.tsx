import { Badge, Select, Text } from "@medusajs/ui"
import type { MemberAreaPermissions } from "@mercurjs/types/permissions"
import i18n from "i18next"
import type { ReactElement } from "react"
import { useFormContext, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { Form } from "../components/common/form"
import { useDocumentDirection } from "../hooks/use-document-direction"
import type { PermissionAreas, RoleGrants } from "./permission-areas"
import { PermissionAreasTable } from "./permission-areas-table"

/** The issue of a form whose table has no checked box. */
export const permissionsRequiredIssue = {
  path: ["permissions"],
  error: (): string => i18n.t("users.permissions.validation.required"),
}

export type PermissionAreasFormValues = {
  role_id: string
  permissions: MemberAreaPermissions
}

export type PermissionRoleOption = { value: string; labelKey: string }

export type PermissionAreasFieldsProps = {
  data: PermissionAreas
  roles: PermissionRoleOption[]
  grants: RoleGrants
}

/** Role template select and the checkbox table, shared by invite and edit. */
export const PermissionAreasFields = ({
  data,
  roles,
  grants,
}: PermissionAreasFieldsProps): ReactElement => {
  const { t } = useTranslation()
  const direction = useDocumentDirection()
  const { control, setValue } = useFormContext<PermissionAreasFormValues>()
  const roleId = useWatch({ control, name: "role_id" })
  const permissions = useWatch({ control, name: "permissions" })

  const administration = grants.isAdministrationRole(roleId)
  const custom = roleId !== "" && grants.isCustomGrant(roleId, permissions, data)

  return (
    <div className="flex flex-col gap-y-4">
      <Form.Field
        control={control}
        name="role_id"
        render={({ field: { onChange, ref, ...field } }) => (
          <Form.Item>
            <Form.Label>{t("fields.role")}</Form.Label>
            <Form.Control>
              <Select
                {...field}
                dir={direction}
                onValueChange={(next) => {
                  onChange(next)
                  setValue("permissions", grants.templateFor(next, data), {
                    shouldDirty: true,
                    shouldValidate: true,
                  })
                }}
              >
                <Select.Trigger
                  ref={ref}
                  data-testid="member-permissions-role-select"
                >
                  <Select.Value placeholder={t("users.selectRole")} />
                </Select.Trigger>
                <Select.Content>
                  {roles.map((role) => (
                    <Select.Item
                      key={role.value}
                      value={role.value}
                      data-testid={`member-permissions-role-option-${role.value}`}
                    >
                      {t(role.labelKey)}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select>
            </Form.Control>
            <Form.Hint>{t("users.permissions.templateHint")}</Form.Hint>
            <Form.ErrorMessage />
          </Form.Item>
        )}
      />
      <Form.Field
        control={control}
        name="permissions"
        render={({ field: { value, onChange } }) => (
          <Form.Item>
            <div className="flex items-center gap-x-2">
              <Text size="small" leading="compact" weight="plus">
                {t("users.permissions.title")}
              </Text>
              {custom && (
                <Badge
                  size="2xsmall"
                  color="blue"
                  data-testid="member-permissions-custom-badge"
                >
                  {t("users.permissions.custom")}
                </Badge>
              )}
            </div>
            <Text size="small" className="text-ui-fg-subtle">
              {administration
                ? t("users.permissions.administrationHint")
                : t("users.permissions.hint")}
            </Text>
            <PermissionAreasTable
              areas={data.areas}
              value={value}
              onChange={onChange}
              disabled={administration}
            />
            <Form.ErrorMessage />
          </Form.Item>
        )}
      />
    </div>
  )
}
