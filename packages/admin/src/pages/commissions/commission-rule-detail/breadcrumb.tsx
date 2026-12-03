import { UIMatch } from "react-router-dom";

import { useCommissionRule } from "../../../hooks/api/commissions";

export const CommissionRuleBreadcrumb = (props: UIMatch) => {
  const { id } = props.params || {};

  const { commission_rate } = useCommissionRule(id ?? "", undefined, {
    enabled: Boolean(id),
  });

  if (!commission_rate) {
    return null;
  }

  return <span>{commission_rate.name}</span>;
};
