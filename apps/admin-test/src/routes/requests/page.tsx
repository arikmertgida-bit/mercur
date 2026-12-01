import { Navigate } from "react-router-dom";
import i18n from "i18next";
import type { RouteConfig } from "@mercurjs/dashboard-sdk";
import { InboxSolid } from "@medusajs/icons";
import { useCan } from "@mercurjs/dashboard-shared";

export const config: RouteConfig = {
  label: "domain",
  translationNs: "requests",
  icon: InboxSolid,
  permissions: ["requests:view", "reviews:view"],
};

export const handle = {
  permissions: ["requests:view", "reviews:view"],
  requireAll: false,
  breadcrumb: () => i18n.t("requests.domain"),
};

const RequestsPage = () => {
  const canViewRequests = useCan("requests");

  return (
    <Navigate
      to={canViewRequests ? "/requests/categories" : "/requests/reviews"}
      replace
    />
  );
};

export default RequestsPage;
