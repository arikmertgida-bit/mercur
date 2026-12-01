import { Spinner } from "@medusajs/icons";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useMe } from "../../../hooks/api/users";
import {
  PermissionsProvider,
  type DescribePermission,
} from "@mercurjs/dashboard-shared";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import {
  describePermissionKey,
  type PermissionLabelHolder,
} from "../../../lib/permissions/permission-labels";
import { SearchProvider } from "../../../providers/search-provider";
import { SidebarProvider } from "../../../providers/sidebar-provider";

const HOLDER_LABEL_KEYS: Record<PermissionLabelHolder, string> = {
  area: "users.permissions.requiredItem",
  administration: "users.permissions.administrationOnlyItem",
  founder: "users.permissions.founderOnlyItem",
};

export const ProtectedRoute = () => {
  const location = useLocation();
  const { t } = useTranslation();

  const describePermission: DescribePermission = useCallback(
    (key, right) => {
      const label = describePermissionKey(key, right);
      return label
        ? t(HOLDER_LABEL_KEYS[label.holder], {
            area: t(label.labelKey),
            right: t(`users.permissions.rights.${label.right}`),
          })
        : null;
    },
    [t],
  );

  const { user, isLoading: isLoadingUser } = useMe();
  if (isLoadingUser) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner className="text-ui-fg-interactive animate-spin" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return (
    <PermissionsProvider
      permissions={user.permissions ?? null}
      describePermission={describePermission}
      grantHint={t("permissions.accessDenied.grantHint")}
    >
      <SidebarProvider>
        <SearchProvider>
          <Outlet />
        </SearchProvider>
      </SidebarProvider>
    </PermissionsProvider>
  );
};
