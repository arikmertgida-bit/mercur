import { zodResolver } from "@hookform/resolvers/zod"
import { Button, Heading, Text, toast } from "@medusajs/ui"
import {
  PermissionAreasFields,
  isolateLtr,
  useRequiredParam,
  type PermissionAreas,
} from "@mercurjs/dashboard-shared"
import type { ReactElement } from "react"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"

import { RouteDrawer, useRouteModal } from "../../../components/modals"
import { KeyboundForm } from "../../../components/utilities/keybound-form"
import {
  useAdminGrants,
  useAdminPermissionAreas,
  useSetAdminGrant,
  type AdminGrant,
} from "../../../hooks/api/admin-team"
import { useUser } from "../../../hooks/api/users"
import { ADMIN_ROLE_OPTIONS, AdminGrantSchema, adminGrants } from "../common/admin-grants"

type UserPermissionsFormProps = {
  user: { id: string; email: string }
  /** Nothing is stored for a user who may do nothing yet. */
  grant: AdminGrant | undefined
  data: PermissionAreas
}

const UserPermissionsForm = ({
  user,
  grant,
  data,
}: UserPermissionsFormProps): ReactElement => {
  const { t } = useTranslation()
  const { handleSuccess } = useRouteModal()
  const { mutateAsync, isPending } = useSetAdminGrant(user.id)

  const form = useForm({
    defaultValues: {
      role_id: grant?.role_id ?? "",
      permissions: grant
        ? adminGrants.effectiveGrant(grant.role_id, grant.permissions, data)
        : {},
    },
    resolver: zodResolver(AdminGrantSchema),
  })

  const handleSubmit = form.handleSubmit(async ({ role_id, permissions }) => {
    try {
      await mutateAsync({
        role_id,
        permissions: adminGrants.permissionsPayload(role_id, permissions, data),
      })
      toast.success(
        t("users.permissions.editSuccess", { email: isolateLtr(user.email) })
      )
      handleSuccess()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error))
    }
  })

  return (
    <RouteDrawer.Form form={form}>
      <KeyboundForm
        onSubmit={handleSubmit}
        className="flex flex-1 flex-col overflow-hidden"
      >
        <RouteDrawer.Body className="flex-1 overflow-y-auto">
          <PermissionAreasFields
            data={data}
            roles={ADMIN_ROLE_OPTIONS}
            grants={adminGrants}
          />
        </RouteDrawer.Body>
        <RouteDrawer.Footer>
          <div className="flex items-center gap-x-2">
            <RouteDrawer.Close asChild>
              <Button
                size="small"
                variant="secondary"
                data-testid="user-permissions-cancel"
              >
                {t("actions.cancel")}
              </Button>
            </RouteDrawer.Close>
            <Button
              size="small"
              type="submit"
              isLoading={isPending}
              data-testid="user-permissions-save"
            >
              {t("actions.save")}
            </Button>
          </div>
        </RouteDrawer.Footer>
      </KeyboundForm>
    </RouteDrawer.Form>
  )
}

export const UserPermissions = (): ReactElement => {
  const id = useRequiredParam("id")
  const { t } = useTranslation()
  const { user, isError, error } = useUser(id)
  const grants = useAdminGrants()
  const areas = useAdminPermissionAreas()

  if (isError) {
    throw error
  }
  if (grants.isError) {
    throw grants.error
  }
  if (areas.isError) {
    throw areas.error
  }

  const loaded = !!user && !!grants.data && !!areas.data
  const founder = loaded && grants.data.founder_user_id === user.id

  return (
    <RouteDrawer>
      <RouteDrawer.Header>
        <RouteDrawer.Title asChild>
          <Heading>{t("users.permissions.edit")}</Heading>
        </RouteDrawer.Title>
        <RouteDrawer.Description className="text-ui-fg-subtle">
          {user
            ? t("users.permissions.editDescription", {
                email: isolateLtr(user.email),
              })
            : t("users.permissions.edit")}
        </RouteDrawer.Description>
      </RouteDrawer.Header>
      {loaded && !founder && (
        <UserPermissionsForm
          user={user}
          grant={grants.data.grants.find(({ user_id }) => user_id === user.id)}
          data={areas.data}
        />
      )}
      {founder && (
        <>
          <RouteDrawer.Body>
            <Text size="small" data-testid="user-permissions-not-editable">
              {t("users.permissions.notEditable")}
            </Text>
          </RouteDrawer.Body>
          <RouteDrawer.Footer>
            <RouteDrawer.Close asChild>
              <Button
                size="small"
                variant="secondary"
                data-testid="user-permissions-close"
              >
                {t("actions.close")}
              </Button>
            </RouteDrawer.Close>
          </RouteDrawer.Footer>
        </>
      )}
    </RouteDrawer>
  )
}
