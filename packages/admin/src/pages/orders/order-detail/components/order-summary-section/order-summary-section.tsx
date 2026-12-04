import { ReactNode, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import {
  ArrowDownRightMini,
  ArrowPath,
  ArrowUturnLeft,
  DocumentText,
  ExclamationCircle,
  PencilSquare,
  TriangleDownMini,
} from "@medusajs/icons";
import {
  AdminClaim,
  AdminExchange,
  AdminOrder,
  AdminOrderLineItem,
  AdminOrderPreview,
  AdminPaymentCollection,
  AdminRegion,
  AdminReturn,
} from "@medusajs/types";
import {
  Badge,
  Button,
  clx,
  Container,
  Copy,
  Heading,
  StatusBadge,
  Text,
  toast,
  Tooltip,
  usePrompt,
} from "@medusajs/ui";

import type { AdminReservation } from "@medusajs/types";
import {
  DisplayExtensionZone,
  isOrderActionable,
  isOrderAwaitingAction,
  useActionLocks,
  WidgetZone,
  usePermissions,
  useCan,
  PermissionAction,
} from "@mercurjs/dashboard-shared";
import { format } from "date-fns";
import { ActionMenu } from "../../../../../components/common/action-menu/index.ts";
import DisplayId from "../../../../../components/common/display-id/display-id.tsx";
import { Thumbnail } from "../../../../../components/common/thumbnail/index.ts";
import { useClaims } from "../../../../../hooks/api/claims.tsx";
import { useExchanges } from "../../../../../hooks/api/exchanges.tsx";
import {
  useOrderCommissionLines,
  useOrderPreview,
} from "../../../../../hooks/api/orders.tsx";
import { useMarkPaymentCollectionAsPaid } from "../../../../../hooks/api/payment-collections.tsx";
import { useReservationItems } from "../../../../../hooks/api/reservations.tsx";
import { getReturnItemReasonLabel } from "../../../../../lib/return-item-reason";
import { useReturns } from "../../../../../hooks/api/returns.tsx";
import { useDate } from "../../../../../hooks/use-date.tsx";
import {
  getCreditLineAmount,
  getTotalCreditLines,
} from "../../../../../lib/credit-line.ts";
import { formatCurrency } from "../../../../../lib/format-currency.ts";
import { getReservationsLimitCount } from "../../../../../lib/orders.ts";
import {
  getLocaleAmount,
  getStylizedAmount,
  isAmountLessThenRoundingError,
} from "../../../../../lib/money-amount-helpers.ts";
import { getTotalCaptured } from "../../../../../lib/payment.ts";
import { getReturnableQuantity } from "../../../../../lib/rma.ts";
import ReturnInfoPopover from "./return-info-popover.tsx";
import ShippingInfoPopover from "./shipping-info-popover.tsx";
import { formatPercentage } from "../../../../../lib/percentage-helpers.ts";

type OrderSummarySectionProps = {
  order: AdminOrder;
};

export const OrderSummarySection = ({ order }: OrderSummarySectionProps) => {
  const { t } = useTranslation();
  const prompt = usePrompt();
  const { can } = usePermissions();

  const { reservations } = useReservationItems(
    {
      line_item_id: order?.items?.map((i) => i.id),
      limit: getReservationsLimitCount(order),
    },
    { enabled: Array.isArray(order?.items) && can("reservations") },
  );

  const { order: orderPreview } = useOrderPreview(order.id);

  const unpaidPaymentCollection = order.payment_collections.find(
    (pc) => pc.status === "not_paid",
  );

  const { mutateAsync: markAsPaid } = useMarkPaymentCollectionAsPaid(
    order.id,
    unpaidPaymentCollection?.id ?? "",
  );

  const pendingDifference = order.summary?.pending_difference || 0;
  const isAmountSignificant = !isAmountLessThenRoundingError(
    pendingDifference,
    order.currency_code,
  );

  const showPayment =
    unpaidPaymentCollection && pendingDifference > 0 && isAmountSignificant;
  const showRefund = pendingDifference < 0 && isAmountSignificant;

  const handleMarkAsPaid = async (
    paymentCollection: AdminPaymentCollection,
  ) => {
    const res = await prompt({
      title: t("orders.payment.markAsPaid"),
      description: t("orders.payment.markAsPaidPayment", {
        amount: formatCurrency(
          paymentCollection.amount,
          order.currency_code,
        ),
      }),
      confirmText: t("actions.confirm"),
      cancelText: t("actions.cancel"),
      variant: "confirmation",
    });

    if (!res) {
      return;
    }

    await markAsPaid(
      { order_id: order.id },
      {
        onSuccess: () => {
          toast.success(
            t("orders.payment.markAsPaidPaymentSuccess", {
              amount: formatCurrency(
                paymentCollection.amount,
                order.currency_code,
              ),
            }),
          );
        },
        onError: (error) => {
          toast.error(error.message);
        },
      },
    );
  };

  return (
    <Container
      className="divide-y p-0"
      data-testid="order-summary-section"
    >
      <Header order={order} orderPreview={orderPreview} />
      <ItemBreakdown order={order} reservations={reservations} />
      <CostBreakdown order={order} />
      <DiscountAndTotalBreakdown order={order} />
      <Total order={order} />

      {(showPayment || showRefund) && (
        <div
          className="bg-ui-bg-subtle flex items-center justify-end gap-x-2 rounded-b-xl px-4 py-4"
          data-testid="order-summary-actions"
        >
          {showPayment && (
            <PermissionAction permission="payments:edit">
              <Button
                size="small"
                variant="secondary"
                onClick={() => handleMarkAsPaid(unpaidPaymentCollection)}
                data-testid="order-summary-mark-as-paid-button"
              >
                {t("orders.payment.markAsPaid")}
              </Button>
            </PermissionAction>
          )}

          {showRefund && (
            <PermissionAction permission="orders.refunds:edit">
              <Button
                size="small"
                variant="secondary"
                asChild
                data-testid="order-summary-refund-button"
              >
                <Link to={`/orders/${order.id}/refund`}>
                  {t("orders.payment.refundAmount", {
                    amount: getStylizedAmount(
                      pendingDifference * -1,
                      order?.currency_code,
                    ),
                  })}
                </Link>
              </Button>
            </PermissionAction>
          )}
        </div>
      )}
      <DisplayExtensionZone model="order" zone="summary" data={order} />
    </Container>
  );
};

const Header = ({
  order,
  orderPreview,
}: {
  order: AdminOrder;
  orderPreview?: AdminOrderPreview;
}) => {
  const { t } = useTranslation();
  const lock = useActionLocks("order", order);
  const editLock = lock("edit");
  const returnLock = lock("return");
  const exchangeLock = lock("exchange");
  const claimLock = lock("claim");

  // is ture if there is no shipped items ATM
  const shouldDisableReturn = order.items.every(
    (i) => !(getReturnableQuantity(i) > 0),
  );

  const isOrderEditActive = orderPreview?.order_change?.change_type === "edit";
  // State where creation of order edit was interrupted i.e. order edit is drafted but not confirmed
  const isOrderEditPending =
    orderPreview?.order_change?.change_type === "edit" &&
    orderPreview?.order_change?.status === "pending";

  return (
    <div
      className="flex items-center justify-between px-6 py-4"
      data-testid="order-summary-header"
    >
      <Heading level="h2" data-testid="order-summary-heading">
        {t("fields.summary")}
      </Heading>
      <ActionMenu
        groups={[
          {
            actions: [
              {
                label: t(
                  isOrderEditPending
                    ? "orders.summary.editOrderContinue"
                    : "orders.summary.editOrder",
                ),
                to: `/orders/${order.id}/edits`,
                permission: "orders.edits:edit",
                icon: <PencilSquare />,
                disabledTooltip:
                  editLock ??
                  (isOrderAwaitingAction(order)
                    ? t("orders.requiresAction.actionUnavailable")
                    : undefined),
                disabled:
                  !!editLock ||
                  !isOrderActionable(order) ||
                  (orderPreview?.order_change &&
                    orderPreview?.order_change?.change_type !== "edit") ||
                  (orderPreview?.order_change?.change_type === "edit" &&
                    orderPreview?.order_change?.status === "requested"),
              },
            ],
          },
          {
            actions: [
              {
                label: t("orders.returns.create"),
                to: `/orders/${order.id}/returns`,
                permission: "orders.returns:edit",
                icon: <ArrowUturnLeft />,
                disabledTooltip:
                  returnLock ??
                  (isOrderAwaitingAction(order)
                    ? t("orders.requiresAction.actionUnavailable")
                    : undefined),
                disabled:
                  !!returnLock ||
                  !isOrderActionable(order) ||
                  shouldDisableReturn ||
                  isOrderEditActive ||
                  !!orderPreview?.order_change?.exchange_id ||
                  !!orderPreview?.order_change?.claim_id,
              },
              {
                label:
                  orderPreview?.order_change?.id &&
                  orderPreview?.order_change?.exchange_id
                    ? t("orders.exchanges.manage")
                    : t("orders.exchanges.create"),
                to: `/orders/${order.id}/exchanges`,
                permission: "orders.returns:edit",
                icon: <ArrowPath />,
                disabledTooltip:
                  exchangeLock ??
                  (isOrderAwaitingAction(order)
                    ? t("orders.requiresAction.actionUnavailable")
                    : undefined),
                disabled:
                  !!exchangeLock ||
                  !isOrderActionable(order) ||
                  shouldDisableReturn ||
                  isOrderEditActive ||
                  (!!orderPreview?.order_change?.return_id &&
                    !orderPreview?.order_change?.exchange_id) ||
                  !!orderPreview?.order_change?.claim_id,
              },
              {
                label:
                  orderPreview?.order_change?.id &&
                  orderPreview?.order_change?.claim_id
                    ? t("orders.claims.manage")
                    : t("orders.claims.create"),
                to: `/orders/${order.id}/claims`,
                permission: "orders.returns:edit",
                icon: <ExclamationCircle />,
                disabledTooltip:
                  claimLock ??
                  (isOrderAwaitingAction(order)
                    ? t("orders.requiresAction.actionUnavailable")
                    : undefined),
                disabled:
                  !!claimLock ||
                  !isOrderActionable(order) ||
                  shouldDisableReturn ||
                  isOrderEditActive ||
                  (!!orderPreview?.order_change?.return_id &&
                    !orderPreview?.order_change?.claim_id) ||
                  !!orderPreview?.order_change?.exchange_id,
              },
            ],
          },
        ]}
        data-testid="order-summary-action-menu"
      />
    </div>
  );
};

const Item = ({
  order,
  item,
  currencyCode,
  reservation,
  returns,
  claims,
  exchanges,
}: {
  order: AdminOrder;
  item: AdminOrderLineItem;
  currencyCode: string;
  reservation?: AdminReservation;
  returns: AdminReturn[];
  claims: AdminClaim[];
  exchanges: AdminExchange[];
}) => {
  const { t } = useTranslation();

  const isInventoryManaged = !!item.variant?.inventory_items?.length;
  const hasInventoryKit =
    (item.variant?.inventory_items?.length || 0) > 1 ||
    item.variant?.inventory_items?.some((i) => (i.required_quantity ?? 0) > 1);
  const hasUnfulfilledItems =
    item.quantity - item.detail.fulfilled_quantity > 0;

  const captionSku = item.variant_sku ?? null;

  return (
    <>
      <div
        key={item.id}
        className="text-ui-fg-subtle grid grid-cols-2 items-center gap-x-4 px-6 py-4"
        data-testid={`order-summary-item-${item.id}`}
      >
        <div
          className="flex items-start gap-x-4"
          data-testid={`order-summary-item-${item.id}-info`}
        >
          <Thumbnail src={item.thumbnail} />
          <div>
            <Text
              size="small"
              leading="compact"
              className="text-ui-fg-base"
              data-testid={`order-summary-item-${item.id}-title`}
            >
              {item.title}
            </Text>

            {captionSku && (
              <div
                className="flex items-center gap-x-1"
                data-testid={`order-summary-item-${item.id}-sku`}
              >
                <Text size="small">{captionSku}</Text>
                <Copy content={captionSku} className="text-ui-fg-muted" />
              </div>
            )}
            <Text
              size="small"
              data-testid={`order-summary-item-${item.id}-options`}
            >
              {item.variant?.options?.map((o) => o.value).join(" · ")}
            </Text>
          </div>
        </div>

        <div
          className="grid grid-cols-3 items-center gap-x-4"
          data-testid={`order-summary-item-${item.id}-pricing`}
        >
          <div className="flex items-center justify-end gap-x-4">
            <Text
              size="small"
              data-testid={`order-summary-item-${item.id}-unit-price`}
            >
              {getLocaleAmount(item.unit_price, currencyCode)}
            </Text>
          </div>

          <div
            className="flex items-center gap-x-2"
            data-testid={`order-summary-item-${item.id}-quantity`}
          >
            <div className="w-fit min-w-[27px]">
              <Text size="small">
                <span className="tabular-nums">{item.quantity}</span>x
              </Text>
            </div>

            <div className="overflow-visible">
              {isInventoryManaged && hasUnfulfilledItems && (
                <StatusBadge
                  color={reservation ? "green" : "orange"}
                  className="text-nowrap"
                  data-testid={`order-summary-item-${item.id}-reservation-badge`}
                >
                  {reservation
                    ? t("orders.reservations.allocatedLabel")
                    : t("orders.reservations.notAllocatedLabel")}
                </StatusBadge>
              )}
              <WidgetZone id="orders.detail.item" data={{ order, item }} />
            </div>
          </div>

          <div className="flex items-center justify-end">
            <Text
              size="small"
              className="pt-[1px]"
              data-testid={`order-summary-item-${item.id}-subtotal`}
            >
              {getLocaleAmount(item.subtotal || 0, currencyCode)}
            </Text>
          </div>
        </div>
      </div>

      {hasInventoryKit && <InventoryKitBreakdown item={item} />}

      {returns.map((r) => (
        <ReturnBreakdown key={r.id} orderReturn={r} itemId={item.id} />
      ))}

      {claims.map((claim) => (
        <ClaimBreakdown key={claim.id} claim={claim} itemId={item.id} />
      ))}

      {exchanges.map((exchange) => (
        <ExchangeBreakdown
          key={exchange.id}
          exchange={exchange}
          itemId={item.id}
        />
      ))}
    </>
  );
};

const ItemBreakdown = ({
  order,
  reservations,
}: {
  order: AdminOrder;
  reservations?: AdminReservation[];
}) => {
  const canViewReturns = useCan("orders.returns");

  const { claims = [] } = useClaims(
    {
      order_id: order.id,
      fields: "*additional_items",
    },
    { enabled: canViewReturns },
  );

  const { exchanges = [] } = useExchanges(
    {
      order_id: order.id,
      fields: "*additional_items",
    },
    { enabled: canViewReturns },
  );

  const { returns = [] } = useReturns(
    {
      order_id: order.id,
      fields: "*items,*items.reason",
    },
    { enabled: canViewReturns },
  );

  const reservationsMap = useMemo(
    () => new Map((reservations || []).map((r) => [r.line_item_id, r])),
    [reservations],
  );

  return (
    <div data-testid="order-summary-items-breakdown">
      {order.items?.map((item) => {
        const reservation = reservationsMap.get(item.id);

        return (
          <Item
            order={order}
            key={item.id}
            item={item}
            currencyCode={order.currency_code}
            reservation={reservation}
            returns={returns}
            exchanges={exchanges}
            claims={claims}
          />
        );
      })}
    </div>
  );
};

const Cost = ({
  label,
  value,
  secondaryValue,
  tooltip,
}: {
  label: ReactNode;
  value: string | number;
  secondaryValue?: string;
  tooltip?: ReactNode;
}) => (
  <div className="grid grid-cols-3 items-center">
    <Text size="small" leading="compact">
      {label} {tooltip}
    </Text>
    <div className="text-right">
      <Text size="small" leading="compact">
        {secondaryValue}
      </Text>
    </div>
    <div className="text-right">
      <Text size="small" leading="compact">
        {value}
      </Text>
    </div>
  </div>
);

const CostBreakdown = ({
  order,
}: {
  order: AdminOrder & { region?: AdminRegion | null };
}) => {
  const { t } = useTranslation();
  const [isTaxOpen, setIsTaxOpen] = useState(false);
  const [isShippingOpen, setIsShippingOpen] = useState(false);
  const [isCommissionOpen, setIsCommissionOpen] = useState(false);

  const { commission_lines } = useOrderCommissionLines(order.id);
  const hasCommission = commission_lines.length > 0;
  const commissionTotal = commission_lines.reduce(
    (acc, line) => acc + (line.amount ?? 0),
    0
  );
  const commissionItemTitleById = useMemo(() => {
    const map = new Map<string, string>();
    order.items?.forEach((item) => {
      map.set(item.id, item.product_title ?? item.title);
    });
    return map;
  }, [order.items]);

  const taxCodes = useMemo(() => {
    const taxCodeMap: { [key: string]: { total: number; rate: number } } = {};

    order.items.forEach((item) => {
      item.tax_lines?.forEach((line) => {
        const currTotal = line.subtotal || 0;
        const prevTotal = taxCodeMap[line.code]?.total || 0;
        taxCodeMap[line.code] = {
          total: prevTotal + currTotal,
          rate: line.rate,
        };
      });
    });

    order.shipping_methods.forEach((sm) => {
      sm.tax_lines?.forEach((line) => {
        const currTotal = line.subtotal || 0;
        const prevTotal = taxCodeMap[line.code]?.total || 0;
        taxCodeMap[line.code] = {
          total: prevTotal + currTotal,
          rate: line.rate,
        };
      });
    });

    return taxCodeMap;
  }, [order]);

  const hasTaxes = !!Object.keys(taxCodes).length;

  return (
    <div
      className="text-ui-fg-subtle flex flex-col gap-y-2 px-6 py-4"
      data-testid="order-summary-cost-breakdown"
    >
      <Cost
        label={t("orders.summary.itemSubtotal")}
        value={getLocaleAmount(order.item_subtotal, order.currency_code)}
      />
      <Cost
        label={
          <button
            type="button"
            aria-expanded={isShippingOpen}
            onClick={() => setIsShippingOpen((o) => !o)}
            className="flex cursor-pointer items-center gap-1"
          >
            <span>{t("orders.summary.shippingSubtotal")}</span>
            <TriangleDownMini
              style={{
                transform: `rotate(${isShippingOpen ? 0 : -90}deg)`,
              }}
            />
          </button>
        }
        value={getLocaleAmount(order.shipping_subtotal, order.currency_code)}
      />

      {isShippingOpen && (
        <div className="flex flex-col gap-1 pl-5">
          {(order.shipping_methods || [])
            .sort(
              (m1, m2) =>
                new Date(m1.created_at).getTime() -
                new Date(m2.created_at).getTime(),
            )
            .map((sm) => {
              return (
                <div
                  key={sm.id}
                  className="flex items-center justify-between gap-x-2"
                >
                  <div>
                    <span className="txt-small">
                      {sm.name}
                      {sm.detail?.return_id &&
                        ` (${t("fields.returnShipping")})`}{" "}
                      <ShippingInfoPopover shippingMethod={sm} />
                    </span>
                  </div>
                  <div className="relative flex-1">
                    <div className="bottom-[calc(50% - 2px)] absolute h-[1px] w-full border-b border-dashed" />
                  </div>
                  <span className="txt-small text-ui-fg-muted">
                    {getLocaleAmount(sm.subtotal, order.currency_code)}
                  </span>
                </div>
              );
            })}
        </div>
      )}

      <>
        <div className="flex justify-between">
          <button
            type="button"
            aria-expanded={isTaxOpen}
            disabled={!hasTaxes}
            onClick={() => setIsTaxOpen((o) => !o)}
            className={clx("flex items-center gap-1", {
              "cursor-pointer": hasTaxes,
            })}
          >
            <span className="txt-small select-none">
              {t("orders.summary.taxTotal")}
            </span>
            {hasTaxes && (
              <TriangleDownMini
                style={{
                  transform: `rotate(${isTaxOpen ? 0 : -90}deg)`,
                }}
              />
            )}
          </button>

          <div className="text-right">
            <Text size="small" leading="compact">
              {getLocaleAmount(order.original_tax_total, order.currency_code)}
            </Text>
          </div>
        </div>
        {isTaxOpen && (
          <div className="flex flex-col gap-1 pl-5">
            {Object.entries(taxCodes).map(([code, { total, rate }]) => {
              return (
                <div
                  key={code}
                  className="flex items-center justify-between gap-x-2"
                >
                  <div className="flex gap-1">
                    <span className="txt-small">{code}</span>
                    <span className="txt-small">
                      ({formatPercentage(rate)})
                    </span>
                  </div>
                  <div className="relative flex-1">
                    <div className="bottom-[calc(50% - 2px)] absolute h-[1px] w-full border-b border-dashed" />
                  </div>
                  <span className="txt-small text-ui-fg-muted">
                    {getLocaleAmount(total, order.currency_code)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </>

      {hasCommission && (
        <>
          <div className="flex justify-between">
            <button
              type="button"
              aria-expanded={isCommissionOpen}
              onClick={() => setIsCommissionOpen((o) => !o)}
              className="flex cursor-pointer items-center gap-1"
            >
              <span className="txt-small select-none">
                {t("fields.commission")}
              </span>
              <TriangleDownMini
                style={{
                  transform: `rotate(${isCommissionOpen ? 0 : -90}deg)`,
                }}
              />
            </button>

            <div className="text-right">
              <Text size="small" leading="compact">
                {getLocaleAmount(commissionTotal, order.currency_code)}
              </Text>
            </div>
          </div>
          {isCommissionOpen && (
            <div className="flex flex-col gap-1 pl-5">
              {commission_lines.map((line) => {
                const label = line.shipping_method_id
                  ? t("fields.shipping")
                  : commissionItemTitleById.get(line.item_id ?? "") ??
                    line.code;
                return (
                  <div
                    key={line.id}
                    className="flex items-center justify-between gap-x-2"
                  >
                    <div>
                      <span className="txt-small">{label}</span>
                    </div>
                    <div className="relative flex-1">
                      <div className="bottom-[calc(50% - 2px)] absolute h-[1px] w-full border-b border-dashed" />
                    </div>
                    <span className="txt-small text-ui-fg-muted">
                      {getLocaleAmount(line.amount, order.currency_code)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
      <div className="text-ui-fg-base flex items-center justify-between">
        <Text className="text-ui-fg-subtle" size="small" leading="compact">
          {t("fields.total")}
        </Text>
        <Text
          className="text-ui-fg-subtle text-bold"
          size="small"
          leading="compact"
        >
          {getLocaleAmount(order.original_total, order.currency_code)}
        </Text>
      </div>
    </div>
  );
};

const DiscountAndTotalBreakdown = ({
  order,
}: {
  order: AdminOrder & { region?: AdminRegion | null };
}) => {
  const { t } = useTranslation();
  const [isDiscountOpen, setIsDiscountOpen] = useState(false);
  const [isCreditLinesOpen, setIsCreditLinesOpen] = useState(false);

  const creditLines = order.credit_lines ?? [];

  const discounts = useMemo(() => {
    const discounts: {
      type: "item" | "shipping";
      total: number;
      codes: string[];
    }[] = [];
    if (order.item_discount_total) {
      discounts.push({
        type: "item",
        total: order.item_discount_total,
        codes: Array.from(
          new Set(
            order.items
              .flatMap((item) => item.adjustments || [])
              .flatMap((adjustment) =>
                adjustment.code ? [adjustment.code] : [],
              ),
          ),
        ).sort(),
      });
    }
    if (order.shipping_discount_total) {
      discounts.push({
        type: "shipping",
        total: order.shipping_discount_total,
        codes: Array.from(
          new Set(
            order.shipping_methods
              .flatMap((shippingMethod) => shippingMethod.adjustments || [])
              .flatMap((adjustment) =>
                adjustment.code ? [adjustment.code] : [],
              ),
          ),
        ).sort(),
      });
    }
    return discounts;
  }, [order]);

  const hasDiscount = discounts.length > 0;
  const hasCreditLines = creditLines.length > 0;

  return (
    <div
      className="text-ui-fg-subtle flex flex-col gap-y-2 px-6 py-4"
      data-testid="order-summary-discount-breakdown"
    >
      <Cost
        label={
          <button
            type="button"
            aria-expanded={isDiscountOpen}
            disabled={!hasDiscount}
            onClick={() => setIsDiscountOpen((o) => !o)}
            className={clx("flex items-center gap-1", {
              "cursor-pointer": hasDiscount,
            })}
            data-testid="order-summary-discount-toggle"
          >
            <span>{t("orders.summary.discountTotal")}</span>
            {hasDiscount && (
              <TriangleDownMini
                style={{
                  transform: `rotate(${isDiscountOpen ? 0 : -90}deg)`,
                }}
              />
            )}
          </button>
        }
        value={getLocaleAmount(order.discount_total, order.currency_code)}
      />
      {isDiscountOpen && (
        <div className="flex flex-col gap-1 pl-5">
          {discounts.map(({ type, total, codes }) => {
            return (
              <div
                key={type}
                className="flex items-center justify-between gap-x-2"
              >
                <div className="flex gap-1">
                  <span className="txt-small">{t(`fields.${type}`)}</span>
                  <span className="txt-small">({codes.join(", ")})</span>
                </div>
                <div className="relative flex-1">
                  <div className="bottom-[calc(50% - 2px)] absolute h-[1px] w-full border-b border-dashed" />
                </div>
                <span className="txt-small text-ui-fg-muted">
                  {getLocaleAmount(total, order.currency_code)}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {hasCreditLines && (
        <>
          <Cost
            label={
              <button
                type="button"
                aria-expanded={isCreditLinesOpen}
                onClick={() => setIsCreditLinesOpen((o) => !o)}
                className="flex cursor-pointer items-center gap-1"
              >
                <span>{t("orders.creditLines.title")}</span>
                <TriangleDownMini
                  style={{
                    transform: `rotate(${isCreditLinesOpen ? 0 : -90}deg)`,
                  }}
                />
              </button>
            }
            value={getLocaleAmount(
              order.credit_line_total,
              order.currency_code,
            )}
          />
          {isCreditLinesOpen && (
            <div className="flex flex-col gap-1 pl-5">
              {creditLines.map((creditLine) => {
                const prettyReference = creditLine.reference
                  ?.split("_")
                  .join(" ")
                  .split("-")
                  .join(" ");

                return (
                  <div
                    key={creditLine.id}
                    className="flex items-center justify-between gap-x-2"
                  >
                    <div className="flex items-center">
                      <Text
                        size="small"
                        leading="compact"
                        weight="plus"
                        className="txt-small text-ui-fg-subtle font-medium"
                      >
                        <DisplayId id={creditLine.id} />
                      </Text>
                      <span className="txt-small text-ui-fg-subtle mx-1">
                        -
                      </span>
                      <Tooltip
                        content={format(
                          new Date(creditLine.created_at),
                          "dd MMM, yyyy, HH:mm:ss",
                        )}
                      >
                        <Text
                          size="small"
                          leading="compact"
                          className="txt-small text-ui-fg-subtle"
                        >
                          {format(
                            new Date(creditLine.created_at),
                            "dd MMM, yyyy",
                          )}
                        </Text>
                      </Tooltip>
                      <span className="txt-small text-ui-fg-subtle mx-1">
                        -
                      </span>
                      <Text
                        size="small"
                        leading="compact"
                        className="txt-small text-ui-fg-subtle capitalize"
                      >
                        ({prettyReference})
                      </Text>
                    </div>
                    <div className="relative flex-1">
                      <div className="bottom-[calc(50% - 2px)] absolute h-[1px] w-full border-b border-dashed" />
                    </div>
                    <span className="txt-small text-ui-fg-muted">
                      {getLocaleAmount(
                        getCreditLineAmount(creditLine),
                        order.currency_code,
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      <div className="text-ui-fg-base flex items-center justify-between">
        <Text className="text-ui-fg-subtle" size="small" leading="compact">
          {t("orders.summary.totalAfterDiscount")}
        </Text>
        <Text
          className="text-ui-fg-subtle text-bold"
          size="small"
          leading="compact"
        >
          {getLocaleAmount(order.total, order.currency_code)}
        </Text>
      </div>
    </div>
  );
};

const InventoryKitBreakdown = ({ item }: { item: AdminOrderLineItem }) => {
  const { t } = useTranslation();

  const [isOpen, setIsOpen] = useState(false);

  const inventory = item.variant?.inventory_items || [];

  return (
    <>
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((o) => !o)}
        className="flex w-full cursor-pointer items-center gap-2 border-t border-dashed px-6 py-4"
      >
        <TriangleDownMini
          style={{
            transform: `rotate(${isOpen ? 0 : -90}deg)`,
          }}
        />
        <span className="text-ui-fg-muted txt-small select-none">
          {t("orders.summary.inventoryKit", { count: inventory.length })}
        </span>
      </button>
      {isOpen && (
        <div className="flex flex-col gap-1 px-6 pb-4">
          {inventory.map((i) => {
            const inventoryItem = i.inventory;

            if (!inventoryItem) {
              return null;
            }

            return (
              <div
                key={inventoryItem.id}
                className="flex items-center justify-between gap-x-2"
              >
                <div>
                  <span className="txt-small text-ui-fg-subtle font-medium">
                    {inventoryItem.title}

                    {inventoryItem.sku && (
                      <span className="text-ui-fg-subtle font-normal">
                        {" "}
                        ⋅ {inventoryItem.sku}
                      </span>
                    )}
                  </span>
                </div>
                <div className="relative flex-1">
                  <div className="bottom-[calc(50% - 2px)] absolute h-[1px] w-full border-b border-dashed" />
                </div>
                <span className="txt-small text-ui-fg-muted">
                  {i.required_quantity}x
                </span>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
};

const ReturnBreakdownWithDamages = ({
  orderReturn,
  itemId,
}: {
  orderReturn: AdminReturn;
  itemId: string;
}) => {
  const { t } = useTranslation();

  const item = orderReturn?.items?.find((ri) => ri.item_id === itemId);
  const damagedQuantity = item?.damaged_quantity || 0;
  const reasonLabel = item ? getReturnItemReasonLabel(item) : null;

  return (
    item && (
      <div
        key={orderReturn.id}
        className="txt-compact-small-plus text-ui-fg-subtle bg-ui-bg-subtle flex flex-row justify-between gap-y-2 border-t-2 border-dotted px-6 py-4"
      >
        <div className="flex items-center gap-2">
          <ArrowDownRightMini className="text-ui-fg-muted" />
          <Text size="small">
            {t(`orders.returns.damagedItemsReturned`, {
              quantity: damagedQuantity,
            })}
          </Text>

          {item?.note && (
            <Tooltip content={item.note}>
              <DocumentText className="text-ui-tag-neutral-icon ml-1 inline" />
            </Tooltip>
          )}

          {reasonLabel && (
            <Badge
              size="2xsmall"
              className="cursor-default select-none capitalize"
              rounded="full"
            >
              {reasonLabel}
            </Badge>
          )}
        </div>

        <Text size="small" leading="compact" className="text-ui-fg-muted">
          {t(`orders.returns.damagedItemReceived`)}

          <span className="ml-2">
            <ReturnInfoPopover orderReturn={orderReturn} />
          </span>
        </Text>
      </div>
    )
  );
};

const ReturnBreakdown = ({
  orderReturn,
  itemId,
}: {
  orderReturn: AdminReturn;
  itemId: string;
}) => {
  const { t } = useTranslation();
  const { getRelativeDate } = useDate();

  if (
    !["requested", "received", "partially_received"].includes(
      orderReturn.status || "",
    )
  ) {
    return null;
  }

  const isRequested = orderReturn.status === "requested";
  const item = orderReturn?.items?.find((ri) => ri.item_id === itemId);
  const damagedQuantity = item?.damaged_quantity || 0;
  const reasonLabel = item ? getReturnItemReasonLabel(item) : null;

  return (
    item && (
      <>
        {damagedQuantity > 0 && (
          <ReturnBreakdownWithDamages
            orderReturn={orderReturn}
            itemId={itemId}
          />
        )}
        <div
          key={item.id}
          className="txt-compact-small-plus text-ui-fg-subtle bg-ui-bg-subtle flex flex-row justify-between gap-y-2 border-t-2 border-dotted px-6 py-4"
        >
          <div className="flex items-center gap-2">
            <ArrowDownRightMini className="text-ui-fg-muted" />
            <Text size="small">
              {t(
                `orders.returns.${
                  isRequested ? "returnRequestedInfo" : "returnReceivedInfo"
                }`,
                {
                  requestedItemsCount:
                    item?.[isRequested ? "quantity" : "received_quantity"],
                },
              )}
            </Text>

            {item?.note && (
              <Tooltip content={item.note}>
                <DocumentText className="text-ui-tag-neutral-icon ml-1 inline" />
              </Tooltip>
            )}

            {reasonLabel && (
              <Badge
                size="2xsmall"
                className="cursor-default select-none capitalize"
                rounded="full"
              >
                {reasonLabel}
              </Badge>
            )}
          </div>

          {orderReturn && isRequested && (
            <Text size="small" leading="compact" className="text-ui-fg-muted">
              {getRelativeDate(orderReturn.created_at)}
              <span className="ml-2">
                <ReturnInfoPopover orderReturn={orderReturn} />
              </span>
            </Text>
          )}

          {orderReturn && !isRequested && (
            <Text size="small" leading="compact" className="text-ui-fg-muted">
              {t(`orders.returns.itemReceived`)}

              <span className="ml-2">
                <ReturnInfoPopover orderReturn={orderReturn} />
              </span>
            </Text>
          )}
        </div>
      </>
    )
  );
};

const ClaimBreakdown = ({
  claim,
  itemId,
}: {
  claim: AdminClaim;
  itemId: string;
}) => {
  const { t } = useTranslation();
  const { getRelativeDate } = useDate();
  const items = claim.additional_items.filter(
    (item) => item.item?.id === itemId,
  );

  return (
    !!items.length && (
      <div
        key={claim.id}
        className="txt-compact-small-plus text-ui-fg-subtle bg-ui-bg-subtle flex flex-row justify-between gap-y-2 border-b-2 border-t-2 border-dotted px-6 py-4"
      >
        <div className="flex items-center gap-2">
          <ArrowDownRightMini className="text-ui-fg-muted" />

          <Text size="small">
            {t(`orders.claims.outboundItemAdded`, {
              itemsCount: items.reduce(
                (acc, item) => (acc = acc + item.quantity),
                0,
              ),
            })}
          </Text>
        </div>

        <Text size="small" leading="compact" className="text-ui-fg-muted">
          {getRelativeDate(claim.created_at)}
        </Text>
      </div>
    )
  );
};

const ExchangeBreakdown = ({
  exchange,
  itemId,
}: {
  exchange: AdminExchange;
  itemId: string;
}) => {
  const { t } = useTranslation();
  const { getRelativeDate } = useDate();
  const items = exchange.additional_items.filter(
    (item) => item?.item?.id === itemId,
  );

  return (
    !!items.length && (
      <div
        key={exchange.id}
        className="txt-compact-small-plus text-ui-fg-subtle bg-ui-bg-subtle flex flex-row justify-between gap-y-2 border-b-2 border-t-2 border-dotted px-6 py-4"
      >
        <div className="flex items-center gap-2">
          <ArrowDownRightMini className="text-ui-fg-muted" />
          <Text size="small">
            {t(`orders.exchanges.outboundItemAdded`, {
              itemsCount: items.reduce(
                (acc, item) => (acc = acc + item.quantity),
                0,
              ),
            })}
          </Text>
        </div>

        <Text size="small" leading="compact" className="text-ui-fg-muted">
          {getRelativeDate(exchange.created_at)}
        </Text>
      </div>
    )
  );
};

const Total = ({ order }: { order: AdminOrder }) => {
  const { t } = useTranslation();

  return (
    <div
      className=" flex flex-col gap-y-2 px-6 py-4"
      data-testid="order-summary-total"
    >
      <div
        className="text-ui-fg-base flex items-center justify-between"
        data-testid="order-summary-paid-total"
      >
        <Text className="text-ui-fg-subtle" size="small" leading="compact">
          {t("fields.paidTotal")}
        </Text>
        <Text className="text-ui-fg-subtle" size="small" leading="compact">
          {getStylizedAmount(
            getTotalCaptured(order.payment_collections || []),
            order.currency_code,
          )}
        </Text>
      </div>

      {getTotalCreditLines(order.credit_lines ?? []) > 0 && (
        <div className="text-ui-fg-base flex items-center justify-between">
          <Text className="text-ui-fg-subtle" size="small" leading="compact">
            {t("fields.creditTotal")}
          </Text>

          <Text className="text-ui-fg-subtle" size="small" leading="compact">
            {getStylizedAmount(
              getTotalCreditLines(order.credit_lines ?? []),
              order.currency_code,
            )}
          </Text>
        </div>
      )}

      <div
        className="text-ui-fg-base flex items-center justify-between"
        data-testid="order-summary-outstanding-amount"
      >
        <Text
          className="text-ui-fg-subtle text-semibold"
          size="small"
          leading="compact"
        >
          {t("orders.returns.outstandingAmount")}
        </Text>
        <Text
          className="text-ui-fg-subtle text-bold" // ici
          size="small"
          leading="compact"
        >
          {getStylizedAmount(
            order.summary.pending_difference || 0,
            order.currency_code,
          )}
        </Text>
      </div>
    </div>
  );
};
