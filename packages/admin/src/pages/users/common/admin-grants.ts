import {
  AreaPermissionsSchema,
  createRoleGrants,
  permissionsRequiredIssue,
  type PermissionRoleOption,
} from "@mercurjs/dashboard-shared"
import i18n from "i18next"
import * as zod from "zod"

/** The admin roles of apps/api (modules/permissions/admin-areas.ts). */
export const ADMIN_ROLE = {
  ADMINISTRATION: "role_admin_administration",
  SUPPORT: "role_admin_support",
  CATALOG: "role_admin_catalog",
  ACCOUNTING: "role_admin_accounting",
} as const

export const ADMIN_ROLE_OPTIONS: PermissionRoleOption[] = [
  { value: ADMIN_ROLE.ADMINISTRATION, labelKey: "users.adminRoles.administration" },
  { value: ADMIN_ROLE.SUPPORT, labelKey: "users.adminRoles.support" },
  { value: ADMIN_ROLE.CATALOG, labelKey: "users.adminRoles.catalog" },
  { value: ADMIN_ROLE.ACCOUNTING, labelKey: "users.adminRoles.accounting" },
]

export const ADMIN_ROLE_LABEL_KEYS: Record<string, string> = Object.fromEntries(
  ADMIN_ROLE_OPTIONS.map((role) => [role.value, role.labelKey])
)

/** The shared permission table rules, for the platform's own roles. */
export const adminGrants = createRoleGrants(ADMIN_ROLE.ADMINISTRATION)

const adminGrantShape = {
  // The select starts empty ("") until a role is chosen.
  role_id: zod
    .string()
    .min(1, { error: () => i18n.t("users.inviteForm.validation.roleRequired") }),
  permissions: AreaPermissionsSchema,
}

export const AdminGrantSchema = zod
  .object(adminGrantShape)
  .refine(adminGrants.grantsSomething, permissionsRequiredIssue)

export const InviteAdminUserSchema = zod
  .object({
    email: zod
      .string()
      .trim()
      .email({ error: () => i18n.t("users.inviteForm.validation.emailInvalid") }),
    ...adminGrantShape,
  })
  .refine(adminGrants.grantsSomething, permissionsRequiredIssue)
