import { Button, Heading, Text } from "@medusajs/ui"
import {
  PermissionAreasTable,
  isolateLtr,
  useRequiredParam,
} from "@mercurjs/dashboard-shared"
import type { ReactElement } from "react"
import { useTranslation } from "react-i18next"

import { RouteDrawer } from "../../../components/modals"
import { useMemberPermissionAreas } from "../../../hooks/api/admin-team"
import { STORE_MEMBERS_QUERY, useSellerMembers } from "../../../hooks/api/sellers"
import {
  MEMBER_AREA_LABEL_PREFIX,
  MEMBER_ROLE_LABEL_KEYS,
  memberGrants,
} from "../common/member-grants"

/** What a store's member may do; only the store itself can change it. */
export const StoreMemberPermissions = (): ReactElement => {
  const { t } = useTranslation()
  const sellerId = useRequiredParam("id")
  const memberId = useRequiredParam("member_id")

  const members = useSellerMembers(sellerId, STORE_MEMBERS_QUERY)
  const areas = useMemberPermissionAreas()

  if (members.isError) {
    throw members.error
  }
  if (areas.isError) {
    throw areas.error
  }

  const loaded = !!members.seller_members && !!areas.data
  const member = members.seller_members?.find(({ id }) => id === memberId)
  const email = member?.member?.email
  const roleLabelKey = member && MEMBER_ROLE_LABEL_KEYS[member.role_id]

  return (
    <RouteDrawer>
      <RouteDrawer.Header>
        <RouteDrawer.Title asChild>
          <Heading>{t("stores.members.permissions.view")}</Heading>
        </RouteDrawer.Title>
        <RouteDrawer.Description className="text-ui-fg-subtle">
          {email
            ? t("stores.members.permissions.description", {
                email: isolateLtr(email),
              })
            : t("stores.members.permissions.view")}
        </RouteDrawer.Description>
      </RouteDrawer.Header>
      <RouteDrawer.Body className="flex-1 overflow-y-auto">
        {loaded && member && areas.data && (
          <div className="flex flex-col gap-y-4">
            <div className="flex flex-col gap-y-1">
              <Text size="small" leading="compact" weight="plus">
                {t("fields.role")}
              </Text>
              <Text
                size="small"
                className="text-ui-fg-subtle"
                data-testid="store-member-permissions-role"
              >
                {roleLabelKey ? t(roleLabelKey) : "-"}
              </Text>
            </div>
            <PermissionAreasTable
              areas={areas.data.areas}
              value={memberGrants.effectiveGrant(
                member.role_id,
                member.custom_permissions,
                areas.data
              )}
              disabled={
                member.is_owner || memberGrants.isAdministrationRole(member.role_id)
              }
              areaLabelPrefix={MEMBER_AREA_LABEL_PREFIX}
            />
          </div>
        )}
        {loaded && !member && (
          <Text size="small" data-testid="store-member-permissions-not-found">
            {t("users.permissions.notFound")}
          </Text>
        )}
      </RouteDrawer.Body>
      <RouteDrawer.Footer>
        <RouteDrawer.Close asChild>
          <Button
            size="small"
            variant="secondary"
            data-testid="store-member-permissions-close"
          >
            {t("actions.close")}
          </Button>
        </RouteDrawer.Close>
      </RouteDrawer.Footer>
    </RouteDrawer>
  )
}
