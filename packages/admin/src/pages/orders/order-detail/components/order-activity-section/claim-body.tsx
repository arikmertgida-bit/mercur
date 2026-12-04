import { AdminClaim, AdminReturn } from "@medusajs/types";
import { Button, Text, toast, usePrompt } from "@medusajs/ui";
import { PermissionAction } from "@mercurjs/dashboard-shared";
import { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { useCancelClaim } from "../../../../../hooks/api/claims";

// An open claim has `canceled_at: null` on the wire; Medusa types it as always set.
type ClaimBodyClaim = Pick<AdminClaim, "id" | "order_id" | "additional_items"> & {
  canceled_at?: string | Date | null;
};

export const ClaimBody = ({
  claim,
  claimReturn,
}: {
  claim: ClaimBodyClaim;
  claimReturn?: AdminReturn;
}): ReactNode => {
  const prompt = usePrompt();
  const { t } = useTranslation();

  const isCanceled = !!claim.canceled_at;

  const { mutateAsync: cancelClaim } = useCancelClaim(claim.id, claim.order_id);

  const onCancel = async () => {
    const res = await prompt({
      title: t("orders.claims.cancel.title"),
      description: t("orders.claims.cancel.description"),
      confirmText: t("actions.confirm"),
      cancelText: t("actions.cancel"),
    });

    if (!res) {
      return;
    }

    await cancelClaim().catch((error) => {
      toast.error(error.message);
    });
  };

  const outboundItems = (claim.additional_items || []).reduce(
    (acc, item) => acc + item.quantity,
    0,
  );

  const inboundItems = (claimReturn?.items || []).reduce(
    (acc, item) => acc + item.quantity,
    0,
  );

  return (
    <div>
      {outboundItems > 0 && (
        <Text size="small" className="text-ui-fg-subtle">
          {t("orders.activity.events.claim.itemsInbound", {
            count: outboundItems,
          })}
        </Text>
      )}

      {inboundItems > 0 && (
        <Text size="small" className="text-ui-fg-subtle">
          {t("orders.activity.events.claim.itemsOutbound", {
            count: inboundItems,
          })}
        </Text>
      )}

      {!isCanceled && (
        <PermissionAction permission="orders.returns:edit">
          <Button
            onClick={onCancel}
            className="text-ui-fg-subtle h-auto px-0 leading-none hover:bg-transparent"
            variant="transparent"
            size="small"
          >
            {t("actions.cancel")}
          </Button>
        </PermissionAction>
      )}
    </div>
  );
};
