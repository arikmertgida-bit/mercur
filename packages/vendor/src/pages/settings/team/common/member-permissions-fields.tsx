import {
  AreaPermissionsSchema,
  PermissionAreasFields,
  permissionsRequiredIssue,
  type PermissionAreas,
  type PermissionAreasFormValues,
  type PermissionRoleOption,
} from "@mercurjs/dashboard-shared";
import { SellerRole } from "@mercurjs/types/seller";
import i18n from "i18next";
import * as zod from "zod";

import { grantsSomething, memberGrants } from "./member-permissions";

export const MEMBER_ROLE_OPTIONS: PermissionRoleOption[] = [
  { value: SellerRole.SELLER_ADMINISTRATION, labelKey: "users.roles.administration" },
  { value: SellerRole.INVENTORY_MANAGEMENT, labelKey: "users.roles.inventoryManagement" },
  { value: SellerRole.ORDER_MANAGEMENT, labelKey: "users.roles.orderManagement" },
  { value: SellerRole.ACCOUNTING, labelKey: "users.roles.accounting" },
  { value: SellerRole.SUPPORT, labelKey: "users.roles.support" },
];

export const MEMBER_ROLE_LABEL_KEYS: Record<string, string> = Object.fromEntries(
  MEMBER_ROLE_OPTIONS.map((role) => [role.value, role.labelKey]),
);

// The select starts empty (""), so the field is a string until it holds one
// of the seller roles the member routes accept.
export const memberRoleIdSchema = zod
  .string()
  .min(1, { error: () => i18n.t("users.inviteForm.validation.roleRequired") })
  .pipe(zod.enum(SellerRole));

export const MemberPermissionsSchema = zod
  .object({ role_id: memberRoleIdSchema, permissions: AreaPermissionsSchema })
  .refine(grantsSomething, permissionsRequiredIssue);

export type MemberPermissionsFormValues = PermissionAreasFormValues;

/** Role template select and the checkbox table, shared by invite and edit. */
export const MemberPermissionsFields = ({ data }: { data: PermissionAreas }) => (
  <PermissionAreasFields data={data} roles={MEMBER_ROLE_OPTIONS} grants={memberGrants} />
);
