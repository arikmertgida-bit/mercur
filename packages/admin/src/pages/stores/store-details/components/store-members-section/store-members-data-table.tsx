import { PermissionGrantCell, useCan } from "@mercurjs/dashboard-shared";
import { useMemo } from "react";

import { ArrowPath, Key, Trash, User } from "@medusajs/icons";
import { Badge, toast, usePrompt } from "@medusajs/ui";
import { keepPreviousData } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { useTranslation } from "react-i18next";

import { ActionMenu } from "../../../../../components/common/action-menu";
import { DataTableStatusCell } from "../../../../../components/data-table/components/data-table-status-cell/data-table-status-cell";
import { _DataTable } from "../../../../../components/table/data-table";
import { useMemberPermissionAreas } from "../../../../../hooks/api/admin-team";
import {
  STORE_MEMBERS_QUERY,
  useSellerMembers,
  useSellerInvites,
  useRemoveSellerMember,
  useDeleteSellerInvite,
  useResendSellerInvite,
} from "../../../../../hooks/api/sellers";
import { useMemberTableQuery } from "../../../../../hooks/table/query";
import { useDataTable } from "../../../../../hooks/use-data-table";
import type { MemberAreaPermissions, SellerMemberDTO } from "@mercurjs/types";

import {
  MEMBER_AREA_LABEL_PREFIX,
  MEMBER_ROLE_LABEL_KEYS,
  memberGrants,
} from "../../../common/member-grants";

const PAGE_SIZE = 20;

type MemberRow = {
  kind: "member";
  id: string;
  email: string;
  role_id: string;
  custom_permissions: MemberAreaPermissions | null;
  is_owner: boolean;
  created_at: Date;
  updated_at: Date;
  member: SellerMemberDTO;
};

type InviteRow = {
  kind: "invite";
  id: string;
  email: string;
  role_id: string;
  custom_permissions: MemberAreaPermissions | null;
  is_owner: boolean;
  created_at: Date;
  updated_at: Date;
};

type UserRow = MemberRow | InviteRow;

type StoreMembersDataTableProps = {
  sellerId: string;
};

export const StoreMembersDataTable = ({
  sellerId,
}: StoreMembersDataTableProps) => {
  const { t } = useTranslation();

  const { raw } = useMemberTableQuery({ pageSize: PAGE_SIZE });
  const {
    seller_members,
    isPending: isMembersPending,
    isError,
    error,
  } = useSellerMembers(
    sellerId,
    STORE_MEMBERS_QUERY,
    { placeholderData: keepPreviousData },
  );

  const canViewInvites = useCan("members.invites");
  const { member_invites, isPending: isInvitesPending } = useSellerInvites(
    sellerId,
    undefined,
    { enabled: canViewInvites },
  );

  const rows: UserRow[] = useMemo(() => {
    const members: MemberRow[] = (
      seller_members ?? []
    ).map((m) => ({
      kind: "member",
      id: m.id,
      email: m.member?.email ?? "-",
      role_id: m.role_id,
      custom_permissions: m.custom_permissions ?? null,
      is_owner: Boolean(m.is_owner),
      created_at: m.created_at,
      updated_at: m.updated_at,
      member: m,
    }));

    const hasOwnerMember = members.some((m) => m.is_owner);

    const pendingInvites = (
      member_invites ?? []
    ).filter((invite) => !invite.accepted);

    // If no accepted owner member exists yet and there's only one pending
    // invite, that invite is the future owner. With multiple pending invites
    // ownership is ambiguous (whoever accepts first wins) — skip the badge.
    const inviteIsFutureOwner =
      !hasOwnerMember && pendingInvites.length === 1;

    const invites: InviteRow[] = pendingInvites.map((invite) => ({
      kind: "invite",
      id: invite.id,
      email: invite.email,
      role_id: invite.role_id,
      custom_permissions: invite.custom_permissions ?? null,
      is_owner: inviteIsFutureOwner,
      created_at: invite.created_at,
      updated_at: invite.updated_at,
    }));

    return [...invites, ...members];
  }, [seller_members, member_invites]);

  const columns = useColumns(sellerId);

  const { table } = useDataTable({
    data: rows,
    columns,
    enablePagination: true,
    count: rows.length,
    pageSize: PAGE_SIZE,
    getRowId: (row) => `${row.kind}:${row.id}`,
  });

  if (isError) {
    throw error;
  }

  return (
    <_DataTable
      table={table}
      columns={columns}
      count={rows.length}
      pageSize={PAGE_SIZE}
      pagination
      isLoading={isMembersPending || (canViewInvites && isInvitesPending)}
      queryObject={raw}
      orderBy={[
        { key: "created_at", label: t("fields.createdAt") },
        { key: "updated_at", label: t("fields.updatedAt") },
      ]}
      noRecords={{
        title: t("stores.emptyStates.users.title"),
        message: t(
          "stores.emptyStates.users.message",
          "Invite the first user to manage this store.",
        ),
        icon: <User className="text-ui-fg-subtle" />,
      }}
    />
  );
};

const columnHelper = createColumnHelper<UserRow>();

const useColumns = (sellerId: string) => {
  const { t } = useTranslation();

  return useMemo(
    () => [
      columnHelper.accessor("email", {
        header: () => (
          <div className="flex h-full w-full items-center">
            <span>{t("fields.email")}</span>
          </div>
        ),
        cell: ({ row }) => (
          <div className="flex size-full items-center gap-x-2 overflow-hidden">
            <span className="truncate">{row.original.email}</span>
            {row.original.is_owner && (
              <Badge
                size="2xsmall"
                color="grey"
                className="flex-shrink-0"
              >
                {t("stores.members.mainAdmin")}
              </Badge>
            )}
          </div>
        ),
      }),
      columnHelper.accessor("role_id", {
        header: () => (
          <div className="flex h-full w-full items-center">
            <span>{t("fields.role")}</span>
          </div>
        ),
        cell: ({ row }) => <MemberGrantCell row={row.original} />,
      }),
      columnHelper.display({
        id: "status",
        header: () => (
          <div className="flex h-full w-full items-center">
            <span>{t("fields.status")}</span>
          </div>
        ),
        cell: ({ row }) => {
          const isPending = row.original.kind === "invite";
          return (
            <DataTableStatusCell color={isPending ? "orange" : "green"}>
              {isPending
                ? t("users.status.pending")
                : t("users.status.active")}
            </DataTableStatusCell>
          );
        },
      }),
      columnHelper.display({
        id: "actions",
        cell: ({ row }) => {
          if (row.original.kind === "member") {
            // Owner cannot be removed.
            if (row.original.is_owner) return null;
            return (
              <MemberActions
                member={row.original.member}
                sellerId={sellerId}
              />
            );
          }

          return (
            <InviteActions invite={row.original} sellerId={sellerId} />
          );
        },
      }),
    ],
    [t, sellerId],
  );
};

const MemberGrantCell = ({ row }: { row: UserRow }) => {
  const { t } = useTranslation();
  const { data } = useMemberPermissionAreas();
  const labelKey = MEMBER_ROLE_LABEL_KEYS[row.role_id];

  return (
    <PermissionGrantCell
      roleId={row.role_id}
      roleLabel={labelKey ? t(labelKey) : null}
      customPermissions={row.is_owner ? null : row.custom_permissions}
      areas={data?.areas ?? []}
      grants={memberGrants}
      areaLabelPrefix={MEMBER_AREA_LABEL_PREFIX}
      testId={`store-member-grant-${row.id}`}
    />
  );
};

const InviteActions = ({
  invite,
  sellerId,
}: {
  invite: InviteRow;
  sellerId: string;
}) => {
  const { t } = useTranslation();
  const prompt = usePrompt();
  const { mutateAsync: resend } = useResendSellerInvite(sellerId);
  const { mutateAsync: deleteInvite } = useDeleteSellerInvite(sellerId);

  const handleResend = async () => {
    try {
      await resend({ invite_id: invite.id });
      toast.success(
        t("stores.members.invite.resendSuccess", { email: invite.email }),
      );
    } catch (e) {
      toast.error((e instanceof Error ? e.message : String(e)));
    }
  };

  const handleDelete = async () => {
    const confirmed = await prompt({
      title: t("general.areYouSure"),
      description: t("users.deleteInviteWarning", { email: invite.email }),
      confirmText: t("actions.delete"),
      cancelText: t("actions.cancel"),
    });
    if (!confirmed) {
      return;
    }

    try {
      await deleteInvite({ invite_id: invite.id });
      toast.success(
        t("stores.members.invite.deleteSuccess", { email: invite.email }),
      );
    } catch (e) {
      toast.error((e instanceof Error ? e.message : String(e)));
    }
  };

  const groups = [
    {
      actions: [
        {
          icon: <ArrowPath />,
          label: t("users.resendInvite"),
          onClick: handleResend,
          permission: "members.invites:edit" as const,
        },
      ],
    },
    {
      actions: [
        {
          icon: <Trash />,
          label: t("actions.delete"),
          onClick: handleDelete,
          permission: "members.invites:manage" as const,
        },
      ],
    },
  ];

  return <ActionMenu groups={groups} />;
};

const MemberActions = ({
  member,
  sellerId,
}: {
  member: SellerMemberDTO;
  sellerId: string;
}) => {
  const { t } = useTranslation();
  const prompt = usePrompt();
  const { mutateAsync: removeMember } = useRemoveSellerMember(
    sellerId,
    member.id,
  );

  const handleRemove = async () => {
    const confirmed = await prompt({
      title: t("general.areYouSure"),
      description: t("users.deleteUserWarning", {
        name: member.member?.email,
      }),
      confirmText: t("actions.remove"),
      cancelText: t("actions.cancel"),
    });
    if (!confirmed) {
      return;
    }

    try {
      await removeMember();
      toast.success(
        t("users.deleteUserSuccess", {
          name: member.member?.email,
        }),
      );
    } catch (e) {
      toast.error((e instanceof Error ? e.message : String(e)));
    }
  };

  return (
    <ActionMenu
      groups={[
        {
          actions: [
            {
              icon: <Key />,
              label: t("stores.members.permissions.view"),
              to: `members/${member.id}/permissions`,
              permission: "members:view",
            },
          ],
        },
        {
          actions: [
            {
              icon: <Trash />,
              label: t("actions.remove"),
              onClick: handleRemove,
              permission: "members:manage",
            },
          ],
        },
      ]}
    />
  );
};
