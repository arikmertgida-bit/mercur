import { useEffect, useState } from "react";
import {
  ArrowUturnLeft,
  Buildings,
  ChatBubble,
  CogSixTooth,
  CurrencyDollar,
  CreditCardRefresh,
  EllipsisHorizontal,
  MagnifyingGlass,
  MinusMini,
  Plus,
  ReceiptPercent,
  ShoppingCart,
  Tag,
  Users,
} from "@medusajs/icons";
import {
  Avatar,
  Divider,
  DropdownMenu,
  IconButton,
  Text,
  clx,
  toast,
} from "@medusajs/ui";
import { Fragment, useMemo } from "react";
import { Collapsible as RadixCollapsible } from "radix-ui";
import { useTranslation } from "react-i18next";

import { Skeleton } from "../../common/skeleton";
import { BASE_NAV_LINK_CLASSES, INavItem, NavItem } from "../../layout/nav-item";
import { Shell } from "../../layout/shell";

import { useLocation, useNavigate } from "react-router-dom";
import { useMe, useSelectSeller, useSellers } from "../../../hooks/api";
import { useUnseenReturnsCount } from "../../../hooks/api/returns";
import { useSearch } from "../../../providers/search-provider";
import {
  SIDEBAR_MENU_CONTENT,
  SIDEBAR_RAIL_FADE,
  useSidebar,
  useSidebarMenuPlacement,
} from "../../../providers/sidebar-provider";
import { UserMenu } from "../user-menu";
import { useDocumentDirection } from "../../../hooks/use-document-direction";
import menuItemsModule from "virtual:mercur/menu-items";
import {
  applyNavOverrides,
  groupNavItems,
  keepReachableNavItems,
  type NavItemGroup,
  orderNotificationBridge,
  supportChatBridge,
  useExtension,
  usePermissions,
  type CoreNavItem,
} from "@mercurjs/dashboard-shared";
import {
  filterMenuItemsByPermissions,
  getMenuItemsByType,
  getNestedMenuItems,
} from "../../../utils/routes";
import { canReachRoute } from "../../../lib/permissions/can-reach-route";

const navId = (to: string) => to.replace(/^\//, "");

const toCoreNavItem = (route: Omit<INavItem, "pathname">): CoreNavItem => ({
  id: navId(route.to),
  label: route.label,
  to: route.to,
  icon: route.icon,
  items: route.items?.map((item) => ({
    id: navId(item.to),
    label: item.label,
    to: item.to,
  })),
});

export const MainLayout = () => {
  return (
    <Shell>
      <MainSidebar />
    </Shell>
  );
};

const allMenuItems = menuItemsModule.menuItems ?? [];

const addNestedItems = (
  to: string,
  menuItems: typeof allMenuItems,
  items?: { label: string; to: string; translationNs?: string }[],
) => {
  const nestedItems = getNestedMenuItems(menuItems, to);
  if (nestedItems.length === 0) {
    return items;
  }

  const nestedNavItems = nestedItems.map((item) => ({
    label: item.label,
    to: item.path,
    translationNs: item.translationNs,
  }));

  return [...(items ?? []), ...nestedNavItems];
};

type SidebarRoute = Omit<INavItem, "pathname"> & { group?: string };

const useSidebarRoutes = () => {
  const coreRoutes = useCoreRoutes();
  const extension = useExtension();
  const navOverrides = extension.getNavOverrides();
  const permissions = usePermissions();
  const { hasAnyPermission, hasAllPermissions } = permissions;

  // Hides links the actor can't open. `RoutePermissionGuard` is what actually
  // refuses the route; this only keeps the sidebar honest.
  const canReach = ({ to }: { to: string }) => canReachRoute(permissions, to);

  const visibleMenuItems = useMemo(
    () =>
      filterMenuItemsByPermissions(allMenuItems, {
        hasAnyPermission,
        hasAllPermissions,
      }),
    [hasAnyPermission, hasAllPermissions],
  );

  const customMenuItems = getMenuItemsByType(visibleMenuItems, "main");

  const routesWithNested = keepReachableNavItems(
    applyNavOverrides(coreRoutes.map(toCoreNavItem), navOverrides).map(
      (route) => ({
        ...route,
        items: addNestedItems(route.to, visibleMenuItems, route.items),
      }),
    ),
    canReach,
  );

  const toNavItem = (item: (typeof customMenuItems)[number]) => {
    const Icon = item.icon;
    return {
      label: item.label,
      to: item.path,
      icon: Icon ? <Icon /> : undefined,
      translationNs: item.translationNs,
      group: item.group,
      items: addNestedItems(item.path, visibleMenuItems),
    };
  };

  /**
   * The core routes above (Orders, Products, ...) are a fixed array with no
   * rank of its own, so a custom page can only be ordered relative to it by
   * opting into a negative `rank` — that pins it above the core list instead
   * of the default (appended after). Every existing custom page keeps its
   * current position untouched since none use a negative rank today.
   */
  const sortedCustomMenuItems = [...customMenuItems].sort(
    (a, b) => (a.rank ?? 0) - (b.rank ?? 0),
  );
  const pinnedCustomRoutes = sortedCustomMenuItems
    .filter((item) => (item.rank ?? 0) < 0)
    .map(toNavItem);
  const trailingCustomRoutes = sortedCustomMenuItems
    .filter((item) => (item.rank ?? 0) >= 0)
    .map(toNavItem);

  const groupById = new Map<string, string | undefined>(
    navOverrides.map((o) => [o.id, o.group]),
  );

  return groupNavItems<SidebarRoute>(
    [
      ...pinnedCustomRoutes,
      ...routesWithNested.map((route) => ({
        ...route,
        group: groupById.get(navId(route.to)),
      })),
      ...trailingCustomRoutes,
    ],
    extension.getNavGroups(),
  );
};

// First sidebar entry the actor can open, in sidebar order. Falls back to the
// settings, which land on the first page open there (the profile needs no
// permission).
export const useLandingRoute = () => {
  const { ungrouped, groups } = useSidebarRoutes();
  const first = [...ungrouped, ...groups.flatMap((group) => group.items)][0];
  return first?.to ?? "/settings";
};

const MainSidebar = () => {
  const { ungrouped, groups } = useSidebarRoutes();

  return (
    <aside className="flex flex-1 flex-col justify-between overflow-y-auto overflow-x-hidden">
      <div className="flex flex-1 flex-col">
        <div className="bg-ui-bg-subtle sticky top-0">
          <Header />
          <div className="px-3">
            <Divider variant="dashed" />
          </div>
        </div>
        <div className="flex flex-1 flex-col justify-between">
          <div className="flex flex-1 flex-col">
            <nav className="flex flex-col gap-y-1 py-3">
              <Searchbar />
              {ungrouped.map((route) => (
                <NavItem key={route.to} {...route} />
              ))}
            </nav>
            {groups.map((group) => (
              <Fragment key={group.id}>
                <div className="px-3">
                  <Divider variant="dashed" />
                </div>
                <SidebarGroup group={group} />
              </Fragment>
            ))}
          </div>
          <UtilitySection />
        </div>

        {/* <div className="bg-ui-bg-subtle sticky bottom-0">
          <UserSection />
        </div> */}
      </div>
    </aside>
  );
};

const SidebarGroup = ({ group }: { group: NavItemGroup<SidebarRoute> }) => {
  const { t } = useTranslation(group.translationNs);

  return (
    <RadixCollapsible.Root
      defaultOpen
      className="py-3"
      data-testid={`sidebar-group-${group.id}`}
    >
      <div className="px-3">
        <div
          className={clx(
            "flex h-7 items-center justify-between overflow-hidden whitespace-nowrap px-2 text-ui-fg-muted",
            SIDEBAR_RAIL_FADE,
          )}
        >
          <Text size="small" leading="compact">
            {group.translationNs ? t(group.label) : group.label}
          </Text>
          <RadixCollapsible.Trigger asChild>
            <IconButton
              size="2xsmall"
              variant="transparent"
              className="static"
              data-testid={`sidebar-group-${group.id}-toggle`}
            >
              <MinusMini className="text-ui-fg-muted" />
            </IconButton>
          </RadixCollapsible.Trigger>
        </div>
      </div>
      <RadixCollapsible.Content>
        <div className="pt-0.5">
          <nav className="flex flex-col gap-y-1">
            {group.items.map((route) => (
              <NavItem key={route.to} {...route} />
            ))}
          </nav>
        </div>
      </RadixCollapsible.Content>
    </RadixCollapsible.Root>
  );
};

const StoreList = ({ currentSellerId }: { currentSellerId: string }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { seller_member } = useMe();
  const { seller_members } = useSellers();
  const { mutate: selectSeller } = useSelectSeller();

  const handleSelect = (sellerId: string) => {
    if (sellerId === currentSellerId) return;
    selectSeller(
      { seller_id: sellerId },
      {
        onSuccess: () => navigate("/", { replace: true }),
        onError: (error) => {
          toast.error(error.message);
        },
      },
    );
  };

  return (
    <>
      {!!seller_members?.length && (
        <DropdownMenu.RadioGroup value={currentSellerId}>
          {seller_members.map((member) => {
            const seller = member.seller;
            return (
              <DropdownMenu.RadioItem
                key={seller.id}
                value={seller.id}
                onClick={(e) => {
                  e.preventDefault();
                  handleSelect(seller.id);
                }}
                className="gap-x-2"
              >
                <Avatar
                  variant="squared"
                  size="xsmall"
                  fallback={seller.name.charAt(0).toUpperCase()}
                />
                <Text
                  size="small"
                  weight="plus"
                  leading="compact"
                  className="truncate"
                >
                  {seller.name}
                </Text>
              </DropdownMenu.RadioItem>
            );
          })}
        </DropdownMenu.RadioGroup>
      )}
      {!!seller_members?.length && <DropdownMenu.Separator />}
      <DropdownMenu.Item
        onClick={() =>
          navigate("/onboarding", {
            state: { email: seller_member?.member.email },
          })
        }
        className="gap-x-2"
      >
        <Plus className="text-ui-fg-subtle" />
        <Text size="small" weight="plus" leading="compact">
          {t("storeSelect.addNewStore")}
        </Text>
      </DropdownMenu.Item>
    </>
  );
};

export const Header = () => {
  const { t } = useTranslation();
  const { seller_member, isPending, isError, error } = useMe();
  const direction = useDocumentDirection();
  const menuPlacement = useSidebarMenuPlacement("start");
  const name = seller_member?.seller.name;
  const fallback = seller_member?.seller?.name?.slice(0, 1).toUpperCase();

  const isLoaded = !isPending && !!seller_member && !!name && !!fallback;

  if (isError) {
    throw error;
  }

  return (
    <div className="w-full p-3">
      <DropdownMenu dir={direction}>
        <DropdownMenu.Trigger
          disabled={!isLoaded}
          className={clx(
            "bg-ui-bg-subtle transition-fg grid w-full grid-cols-[24px_1fr_15px] items-center gap-x-3 rounded-md p-0.5 pe-2 outline-none",
            "hover:bg-ui-bg-subtle-hover",
            "data-[state=open]:bg-ui-bg-subtle-hover",
            "focus-visible:shadow-borders-focus",
          )}
        >
          {fallback ? (
            <Avatar variant="squared" size="xsmall" fallback={fallback} />
          ) : (
            <Skeleton className="h-6 w-6 rounded-md" />
          )}
          <div className={clx("block overflow-hidden whitespace-nowrap text-start", SIDEBAR_RAIL_FADE)}>
            {name ? (
              <Text
                size="small"
                weight="plus"
                leading="compact"
                className="truncate"
              >
                {seller_member.seller.name}
              </Text>
            ) : (
              <Skeleton className="h-[9px] w-[120px]" />
            )}
          </div>
          <EllipsisHorizontal className={clx("text-ui-fg-muted", SIDEBAR_RAIL_FADE)} />
        </DropdownMenu.Trigger>
        {isLoaded && (
          <DropdownMenu.Content {...menuPlacement} className={SIDEBAR_MENU_CONTENT}>
            <div className="flex items-center gap-x-3 px-2 py-1">
              <Avatar variant="squared" size="small" fallback={fallback} />
              <div className="flex flex-col overflow-hidden">
                <Text
                  size="small"
                  weight="plus"
                  leading="compact"
                  className="truncate"
                >
                  {name}
                </Text>
                <Text
                  size="xsmall"
                  leading="compact"
                  className="text-ui-fg-subtle"
                >
                  {t("app.menus.store.label")}
                </Text>
              </div>
            </div>
            <DropdownMenu.Separator />
            <StoreList currentSellerId={seller_member.seller.id} />
          </DropdownMenu.Content>
        )}
      </DropdownMenu>
    </div>
  );
};

const ORDERS_BADGE_CLASSES =
  "pointer-events-none absolute -right-1.5 -top-1.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-brand px-0.5 text-[9px] font-semibold tabular-nums text-white shadow-sm";

function formatOrdersUnreadCount(count: number): string {
  if (count > 9) {
    return "9+";
  }
  return String(count);
}

/**
 * Orders lives in `packages/vendor`'s composable core routes, not a custom
 * `apps/vendor` page — the badge count/mark-read logic lives in the app's
 * messenger client instead, bridged in via `orderNotificationBridge`
 * (this package cannot import app-level code directly).
 */
const OrdersIcon = () => {
  const [unreadCount, setUnreadCount] = useState(0);
  const location = useLocation();

  useEffect(() => {
    return orderNotificationBridge.subscribeUnreadCount(setUnreadCount);
  }, []);

  useEffect(() => {
    const isOrdersRoute =
      location.pathname === "/orders" || location.pathname.startsWith("/orders/");
    if (isOrdersRoute) {
      orderNotificationBridge.requestMarkRead();
    }
  }, [location.pathname]);

  const safeUnreadCount = unreadCount ?? 0;
  const badgeLabel = formatOrdersUnreadCount(safeUnreadCount);

  return (
    <span className="relative inline-flex">
      <ShoppingCart />
      {safeUnreadCount > 0 && (
        <span className={ORDERS_BADGE_CLASSES} aria-hidden="true">
          {badgeLabel}
        </span>
      )}
    </span>
  );
};

/**
 * Polled via `useUnseenReturnsCount` (not the messenger unread cursor Orders
 * uses) because it must decrement by exactly one per return opened — see
 * `useMarkReturnSeen`, fired from the returns list/detail page — instead of
 * bulk-clearing on page visit.
 */
const ReturnsIcon = () => {
  const { data: unseenCount } = useUnseenReturnsCount();
  const safeUnseenCount = unseenCount ?? 0;

  return (
    <span className="relative inline-flex">
      <ArrowUturnLeft />
      {safeUnseenCount > 0 && (
        <span className={ORDERS_BADGE_CLASSES} aria-hidden="true">
          {formatOrdersUnreadCount(safeUnseenCount)}
        </span>
      )}
    </span>
  );
};

export const useCoreRoutes = (): Omit<INavItem, "pathname">[] => {
  const { t } = useTranslation();

  return [
    {
      icon: <OrdersIcon />,
      label: t("orders.domain"),
      to: "/orders",
      items: [
        // TODO: Enable when domin is introduced
        // {
        //   label: t("draftOrders.domain"),
        //   to: "/draft-orders",
        // },
      ],
    },
    {
      icon: <ReturnsIcon />,
      label: t("returns.domain"),
      to: "/returns",
    },
    {
      icon: <Tag />,
      label: t("products.domain"),
      to: "/products",
      items: [
        {
          label: t("collections.domain"),
          to: "/collections",
        },
        {
          label: t("categories.domain"),
          to: "/categories",
        },
        // TODO: Enable when domin is introduced
        // {
        //   label: t("giftCards.domain"),
        //   to: "/gift-cards",
        // },
      ],
    },
    {
      icon: <Buildings />,
      label: t("inventory.domain"),
      to: "/inventory",
      items: [
        {
          label: t("reservations.domain"),
          to: "/reservations",
        },
      ],
    },
    {
      icon: <Users />,
      label: t("customers.domain"),
      to: "/customers",
      items: [
        {
          label: t("customerGroups.domain"),
          to: "/customer-groups",
        },
      ],
    },
    {
      icon: <ReceiptPercent />,
      label: t("promotions.domain"),
      to: "/promotions",
      items: [
        {
          label: t("campaigns.domain"),
          to: "/campaigns",
        },
      ],
    },
    {
      icon: <CurrencyDollar />,
      label: t("priceLists.domain"),
      to: "/price-lists",
    },
    {
      icon: <CreditCardRefresh />,
      label: t("payouts.domain"),
      to: "/payouts",
    },
  ];
};

const Searchbar = () => {
  const { t } = useTranslation();
  const { toggleSearch } = useSearch();

  return (
    <div className="px-3">
      <button
        onClick={toggleSearch}
        className={clx(
          "bg-ui-bg-subtle text-ui-fg-subtle flex w-full items-center gap-x-2.5 rounded-md px-2 py-1 outline-none transition-[padding] duration-200 ease-sidebar motion-reduce:transition-none group-data-[state=collapsed]/sidebar:px-1",
          "hover:bg-ui-bg-subtle-hover",
          "focus-visible:shadow-borders-focus",
        )}
      >
        <MagnifyingGlass className="shrink-0" />
        <div className={clx("flex-1 whitespace-nowrap text-start", SIDEBAR_RAIL_FADE)}>
          <Text size="small" leading="compact" weight="plus">
            {t("app.search.label")}
          </Text>
        </div>
        <Text size="small" leading="compact" className={clx("text-ui-fg-muted", SIDEBAR_RAIL_FADE)}>
          ⌘K
        </Text>
      </button>
    </div>
  );
};

const SupportNavItem = () => {
  const { t } = useTranslation();
  const [unreadCount, setUnreadCount] = useState(0);
  const { mobile, closeMobile } = useSidebar();

  useEffect(() => {
    return supportChatBridge.subscribeUnreadCount(setUnreadCount);
  }, []);

  const handleClick = () => {
    if (mobile) {
      closeMobile();
    }
    supportChatBridge.requestOpen();
  };

  return (
    <div className="px-3" data-testid="sidebar-nav-item-support">
      <button
        type="button"
        onClick={handleClick}
        className={clx(BASE_NAV_LINK_CLASSES, "w-full")}
        data-testid="sidebar-nav-link-support"
      >
        <div className="flex size-6 items-center justify-center">
          <ChatBubble />
        </div>
        <Text size="small" weight="plus" leading="compact">
          {t("messenger.support")}
        </Text>
        {unreadCount > 0 && (
          <span className="ms-auto flex h-4 min-w-[16px] items-center justify-center rounded-full bg-ui-tag-red-bg px-1 text-[10px] font-bold text-ui-tag-red-text">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>
    </div>
  );
};

const UtilitySection = () => {
  const location = useLocation();
  const { t } = useTranslation();

  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-y-0.5 py-3">
        <SupportNavItem />
        <NavItem
          label={t("app.nav.settings.header")}
          to="/settings"
          from={location.pathname}
          icon={<CogSixTooth />}
        />
      </div>
      <div className="px-3">
        <Divider variant="dashed" />
      </div>
      <UserMenu />
    </div>
  );
};
