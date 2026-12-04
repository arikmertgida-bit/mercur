import DisplayId from "@components/common/display-id/display-id";
import { getCreditLineAmount } from "@lib/credit-line";
import { getLocaleAmount } from "@lib/money-amount-helpers";
import type { OrderCreditLineDTO } from "@medusajs/types";
import { Text } from "@medusajs/ui";
import { format } from "date-fns";
import { ReactNode } from "react";

export type CreditLineRefundEntry = Pick<
  OrderCreditLineDTO,
  "id" | "amount" | "reference" | "reference_id" | "created_at"
>;

export const CreditLineRefund = ({
  creditLine,
  currencyCode,
}: {
  creditLine: CreditLineRefundEntry;
  currencyCode: string;
}): ReactNode => {
  const prettyReference = creditLine.reference
    ?.split("_")
    .join(" ")
    .split("-")
    .join(" ");

  const prettyReferenceId = creditLine.reference_id ? (
    <DisplayId id={creditLine.reference_id} />
  ) : null;

  return (
    <div className="divide-y" data-testid="order-payment-credit-line-refund">
      <div className="grid grid-cols-[1fr_1fr_20px] items-center gap-x-4 px-6 py-4 text-ui-fg-subtle sm:grid-cols-[1fr_1fr_1fr_20px]">
        <div className="w-full min-w-[60px] overflow-hidden">
          <Text
            size="small"
            leading="compact"
            weight="plus"
            className="truncate"
          >
            <DisplayId id={creditLine.id} />
          </Text>
          <Text size="small" leading="compact">
            {creditLine.created_at
              ? format(
                  new Date(creditLine.created_at),
                  "dd MMM, yyyy, HH:mm:ss",
                )
              : "-"}
          </Text>
        </div>
        <div className="hidden items-center justify-end sm:flex">
          <Text size="small" leading="compact" className="capitalize">
            {prettyReference} ({prettyReferenceId})
          </Text>
        </div>
        <div className="flex items-center justify-end">
          <Text size="small" leading="compact">
            {getLocaleAmount(getCreditLineAmount(creditLine), currencyCode)}
          </Text>
        </div>
      </div>
    </div>
  );
};
