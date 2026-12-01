import { Key, PencilSquare, Trash } from "@medusajs/icons"
import { HttpTypes } from "@medusajs/types"
import { Container, Heading, Text, toast, usePrompt } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { useNavigate } from "react-router-dom"
import { ActionMenu } from "../../../../../components/common/action-menu"
import { useAdminGrants } from "../../../../../hooks/api/admin-team"
import { useDeleteUser } from "../../../../../hooks/api/users"
import { AdminGrantCell } from "../../../common/admin-grant-cell"

type UserGeneralSectionProps = {
  user: HttpTypes.AdminUser
}

export const UserGeneralSection = ({ user }: UserGeneralSectionProps) => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const prompt = usePrompt()

  const { mutateAsync } = useDeleteUser(user.id)
  const { data: grants } = useAdminGrants()
  const manageable = !!grants && grants.founder_user_id !== user.id

  const name = [user.first_name, user.last_name].filter(Boolean).join(" ")

  const handleDeleteUser = async () => {
    const res = await prompt({
      title: t("general.areYouSure"),
      description: t("users.deleteUserWarning", {
        name: name || user.email,
      }),
      verificationText: name || user.email,
      verificationInstruction: t("general.typeToConfirm"),
      confirmText: t("actions.delete"),
      cancelText: t("actions.cancel"),
    })

    if (!res) {
      return
    }

    await mutateAsync(undefined, {
      onSuccess: () => {
        toast.success(t("users.deleteUserSuccess", { name: user.email }))
        navigate("..")
      },
      onError: (error) => {
        toast.error(error.message)
      },
    })
  }

  return (
    <Container className="divide-y p-0" data-testid="user-general-section-container">
      <div className="flex items-center justify-between px-6 py-4" data-testid="user-general-section-header">
        <Heading data-testid="user-general-section-email">{user.email}</Heading>
        {manageable && (
          <ActionMenu
            groups={[
              {
                actions: [
                  {
                    permission: "users:edit",
                    label: t("actions.edit"),
                    to: "edit",
                    icon: <PencilSquare />,
                  },
                  {
                    permission: "users:edit",
                    label: t("users.permissions.edit"),
                    to: "permissions",
                    icon: <Key />,
                  },
                ],
              },
              {
                actions: [
                  {
                    permission: "users:manage",
                    label: t("actions.delete"),
                    onClick: handleDeleteUser,
                    icon: <Trash />,
                  },
                ],
              },
            ]}
            data-testid="user-general-section-action-menu"
          />
        )}
      </div>
      <div className="text-ui-fg-subtle grid grid-cols-2 items-center px-6 py-4" data-testid="user-general-section-name">
        <Text size="small" leading="compact" weight="plus" data-testid="user-general-section-name-label">
          {t("fields.name")}
        </Text>
        <Text size="small" leading="compact" data-testid="user-general-section-name-value">
          {name || "-"}
        </Text>
      </div>
      <div className="text-ui-fg-subtle grid grid-cols-2 items-center px-6 py-4" data-testid="user-general-section-role">
        <Text size="small" leading="compact" weight="plus">
          {t("fields.role")}
        </Text>
        <Text as="div" size="small" leading="compact">
          <AdminGrantCell userId={user.id} />
        </Text>
      </div>
    </Container>
  )
}
