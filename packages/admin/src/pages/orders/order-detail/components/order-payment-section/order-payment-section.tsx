import { ActionMenu } from "@components/common/action-menu";
import DisplayId from "@components/common/display-id/display-id";
import { useCapturePayment } from "@hooks/api";
import { isOrderActionable, PermissionAction } from "@mercurjs/dashboard-shared";
import { formatCurrency } from "@lib/format-currency";
import { formatProvider } from "@lib/format-provider";
import { getLocaleAmount, getStylizedAmount } from "@lib/money-amount-helpers";
import { getOrderPaymentStatus } from "@lib/order-helpers";
import { getPaymentsFromOrder } from "@lib/orders";
import { getTotalCaptured, getTotalPending } from "@lib/payment";
import { getCreditLineAmount } from "@lib/credit-line";
import { CreditLineRefund, CreditLineRefundEntry } from "./credit-line-refund";
import { ArrowDownRightMini, DocumentText, XCircle } from "@medusajs/icons";
import type { AdminPayment, HttpTypes } from "@medusajs/types";
import {
  Badge,
  Button,
  Container,
  Heading,
  StatusBadge,
  Text,
  toast,
  Tooltip,
  usePrompt,
} from "@medusajs/ui";
import { DisplayExtensionZone } from "@mercurjs/dashboard-shared";
import { format } from "date-fns";
import { Trans, useTranslation } from "react-i18next";

type PaymentBreakdownEntry =
  | { type: "payment"; event: HttpTypes.AdminPayment }
  | { type: "credit_line_refund"; event: CreditLineRefundEntry };

type OrderPaymentSectionProps = {
  order: HttpTypes.AdminOrder;
};

export const OrderPaymentSection = ({ order }: OrderPaymentSectionProps) => {
  const payments = getPaymentsFromOrder(order);

  return (
    <Container
      className="divide-y p-0"
      data-testid="order-payment-section"
    >
      <Header order={order} />

      <PaymentBreakdown
        order={order}
        payments={payments}
        currencyCode={order.currency_code}
      />

      <Total order={order} />
      <DisplayExtensionZone model="order" zone="payment" data={order} />
    </Container>
  );
};

const Header = ({ order }: { order: HttpTypes.AdminOrder }) => {
  const { t } = useTranslation();
  const { label, color } = getOrderPaymentStatus(t, order.payment_status);

  return (
    <div
      className="flex items-center justify-between px-6 py-4"
      data-testid="order-payment-header"
    >
      <Heading level="h2" data-testid="order-payment-heading">
        {t("orders.payment.title")}
      </Heading>

      <StatusBadge
        color={color}
        className="text-nowrap"
        data-testid="order-payment-status-badge"
      >
        {label}
      </StatusBadge>
    </div>
  );
};

const Refund = ({
  refund,
  currencyCode,
}: {
  refund: HttpTypes.AdminRefund;
  currencyCode: string;
}) => {
  const { t } = useTranslation();
  const RefundReasonBadge = refund?.refund_reason && (
    <Badge
      size="2xsmall"
      rounded="full"
      className="line-clamp-1"
      title={refund.refund_reason.label}
    >
      {refund.refund_reason.label}
    </Badge>
  );

  const RefundNoteIndicator = refund.note && (
    <Tooltip content={refund.note}>
      <DocumentText className="ml-1 inline text-ui-tag-neutral-icon" />
    </Tooltip>
  );

  return (
    <div className="flex items-start gap-x-4 bg-ui-bg-subtle px-6 py-4 text-ui-fg-subtle sm:items-center">
      <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex shrink-0 flex-row items-center gap-x-3">
          <ArrowDownRightMini className="text-ui-fg-muted" />
          <div>
            <Text size="small" leading="compact" weight="plus">
              {t("orders.payment.refund")}
            </Text>
            <Text size="small" leading="compact">
              {format(new Date(refund.created_at), "dd MMM, yyyy, HH:mm:ss")}
            </Text>
          </div>
        </div>
        <div className="flex items-center gap-x-3">
          <div className="shrink-0">{RefundNoteIndicator}</div>
          {RefundReasonBadge}
        </div>
      </div>
      <div className="flex shrink-0 items-center justify-end gap-4">
        <Text size="small" leading="compact">
          - {getLocaleAmount(refund.amount, currencyCode)}
        </Text>
        <div className="h-7 w-5" />
      </div>
    </div>
  );
};

const Payment = ({
  order,
  payment,
  refunds,
  currencyCode,
}: {
  order: HttpTypes.AdminOrder;
  payment: HttpTypes.AdminPayment;
  refunds: HttpTypes.AdminRefund[];
  currencyCode: string;
}) => {
  const { t } = useTranslation();
  const prompt = usePrompt();
  const { mutateAsync } = useCapturePayment(order.id, payment.id);

  const handleCapture = async () => {
    const res = await prompt({
      title: t("orders.payment.capture"),
      description: t("orders.payment.capturePayment", {
        amount: formatCurrency(payment.amount, currencyCode),
      }),
      confirmText: t("actions.confirm"),
      cancelText: t("actions.cancel"),
      variant: "confirmation",
    });

    if (!res) {
      return;
    }

    await mutateAsync(
      { amount: payment.amount },
      {
        onSuccess: () => {
          toast.success(
            t("orders.payment.capturePaymentSuccess", {
              amount: formatCurrency(payment.amount, currencyCode),
            }),
          );
        },
        onError: (error) => {
          toast.error(error.message);
        },
      },
    );
  };

  const getPaymentStatusAttributes = (
    payment: AdminPayment,
  ): [string, "green" | "orange" | "red"] => {
    if (payment.canceled_at) {
      return [t("orders.payment.status.canceled"), "red"];
    } else if (payment.captured_at) {
      return [t("orders.payment.status.captured"), "green"];
    } else {
      return [t("orders.status.pending"), "orange"];
    }
  };

  const [status, color] = getPaymentStatusAttributes(payment);

  const showCapture =
    isOrderActionable(order) &&
    payment.captured_at === null &&
    payment.canceled_at === null;

  const totalRefunded =
    payment.refunds?.reduce((acc, next) => next.amount + acc, 0) ?? 0;

  return (
    <div
      className="divide-y"
      data-testid={`order-payment-${payment.id}`}
    >
      <div
        className="grid grid-cols-[1fr_1fr_1fr_20px] items-center gap-x-4 px-6 py-4 text-ui-fg-subtle sm:grid-cols-[1fr_1fr_1fr_1fr_20px]"
        data-testid={`order-payment-${payment.id}-row`}
      >
        <div className="w-full min-w-[60px] overflow-hidden">
          <Text
            size="small"
            leading="compact"
            weight="plus"
            className="truncate"
            data-testid={`order-payment-${payment.id}-id`}
          >
            <DisplayId id={payment.id} />
          </Text>
          <Text
            size="small"
            leading="compact"
            data-testid={`order-payment-${payment.id}-date`}
          >
            {payment.created_at
              ? format(new Date(payment.created_at), "dd MMM, yyyy, HH:mm:ss")
              : "-"}
          </Text>
        </div>
        <div className="hidden items-center justify-end sm:flex">
          <Text
            size="small"
            leading="compact"
            data-testid={`order-payment-${payment.id}-provider`}
          >
            {formatProvider(payment.provider_id, t)}
          </Text>
        </div>
        <div className="flex items-center justify-end">
          <StatusBadge
            color={color}
            className="text-nowrap"
            data-testid={`order-payment-${payment.id}-status`}
          >
            {status}
          </StatusBadge>
        </div>
        <div className="flex items-center justify-end">
          <Text
            size="small"
            leading="compact"
            data-testid={`order-payment-${payment.id}-amount`}
          >
            {getLocaleAmount(payment.amount, payment.currency_code)}
          </Text>
        </div>
        <ActionMenu
          groups={[
            {
              actions: [
                {
                  label: t("orders.payment.createRefund"),
                  icon: <XCircle />,
                  to: `/orders/${order.id}/refund?paymentId=${payment.id}`,
                  permission: "orders.refunds:edit",
                  disabled:
                    !isOrderActionable(order) ||
                    !payment.captured_at ||
                    !!payment.canceled_at ||
                    totalRefunded >= payment.amount,
                },
              ],
            },
          ]}
          data-testid={`order-payment-${payment.id}-action-menu`}
        />
      </div>
      {showCapture && (
        <div
          className="flex items-center justify-between bg-ui-bg-subtle px-6 py-4"
          data-testid={`order-payment-${payment.id}-capture-section`}
        >
          <div className="flex items-center gap-x-2">
            <ArrowDownRightMini className="shrink-0 text-ui-fg-muted" />
            <Text size="small" leading="compact">
              <Trans
                i18nKey="orders.payment.isReadyToBeCaptured"
                components={[<DisplayId key={payment.id} id={payment.id} />]}
              />
            </Text>
          </div>

          <PermissionAction permission="payments:edit">
            <Button
              className="shrink-0"
              size="small"
              variant="secondary"
              onClick={handleCapture}
              data-testid={`order-payment-${payment.id}-capture-button`}
            >
              <span className="hidden sm:block">
                {t("orders.payment.capture")}
              </span>
              <span className="sm:hidden">
                {t("orders.payment.capture_short")}
              </span>
            </Button>
          </PermissionAction>
        </div>
      )}
      {refunds.map((refund) => (
        <Refund key={refund.id} refund={refund} currencyCode={currencyCode} />
      ))}
    </div>
  );
};

const PaymentBreakdown = ({
  order,
  payments,
  currencyCode,
}: {
  order: HttpTypes.AdminOrder;
  payments: HttpTypes.AdminPayment[];
  currencyCode: string;
}) => {
  const creditLineRefunds = (order.credit_lines ?? []).filter(
    (creditLine) => getCreditLineAmount(creditLine) < 0,
  );

  const entries: PaymentBreakdownEntry[] = [
    ...payments.map((event) => ({ type: "payment" as const, event })),
    ...creditLineRefunds.map((event) => ({
      type: "credit_line_refund" as const,
      event,
    })),
  ].sort(
    (a, b) =>
      new Date(a.event.created_at ?? 0).getTime() -
      new Date(b.event.created_at ?? 0).getTime(),
  );

  return (
    <div
      className="flex flex-col divide-y"
      data-testid="order-payment-breakdown"
    >
      {entries.map(({ type, event }) => {
        switch (type) {
          case "payment":
            return (
              <Payment
                key={event.id}
                order={order}
                payment={event}
                refunds={event.refunds ?? []}
                currencyCode={currencyCode}
              />
            );
          case "credit_line_refund":
            return (
              <CreditLineRefund
                key={event.id}
                creditLine={event}
                currencyCode={currencyCode}
              />
            );
        }
      })}
    </div>
  );
};

const Total = ({ order }: { order: HttpTypes.AdminOrder }) => {
  const { t } = useTranslation();
  const totalPending = getTotalPending(order.payment_collections);

  return (
    <div
      className="flex flex-col gap-y-4 px-6 py-4"
      data-testid="order-payment-total"
    >
      <div
        className="flex items-center justify-between"
        data-testid="order-payment-total-paid"
      >
        <Text size="small" weight="plus" leading="compact">
          {t("orders.payment.totalPaidByCustomer")}
        </Text>

        <Text size="small" weight="plus" leading="compact">
          {getStylizedAmount(
            getTotalCaptured(order.payment_collections),
            order.currency_code,
          )}
        </Text>
      </div>

      {order.status !== "canceled" && totalPending > 0 && (
        <div
          className="flex items-center justify-between"
          data-testid="order-payment-total-pending"
        >
          <Text size="small" weight="plus" leading="compact">
            {t("orders.payment.totalPending")}
          </Text>

          <Text size="small" weight="plus" leading="compact">
            {getStylizedAmount(totalPending, order.currency_code)}
          </Text>
        </div>
      )}
    </div>
  );
};
