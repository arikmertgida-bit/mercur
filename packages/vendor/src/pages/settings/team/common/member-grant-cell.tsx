import { PermissionGrantCell } from "@mercurjs/dashboard-shared";
import type { MemberAreaPermissions } from "@mercurjs/types";
import { useTranslation } from "react-i18next";

import { useMemberPermissionAreas } from "@hooks/api";

import { memberGrants } from "./member-permissions";
import { MEMBER_ROLE_LABEL_KEYS } from "./member-permissions-fields";

type MemberGrantCellProps = {
  roleId: string;
  customPermissions: MemberAreaPermissions | null | undefined;
  testId: string;
};

/** Role label, plus a "Custom" badge listing the checked areas. */
export const MemberGrantCell = ({ roleId, customPermissions, testId }: MemberGrantCellProps) => {
  const { t } = useTranslation();
  const { data } = useMemberPermissionAreas();
  const labelKey = MEMBER_ROLE_LABEL_KEYS[roleId];

  return (
    <PermissionGrantCell
      roleId={roleId}
      roleLabel={labelKey ? t(labelKey) : null}
      customPermissions={customPermissions}
      areas={data?.areas ?? []}
      grants={memberGrants}
      testId={testId}
    />
  );
};
