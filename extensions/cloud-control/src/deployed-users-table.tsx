import { Avatar, HStack, Text } from "@chakra-ui/react";
import { EmptyState } from "@pstdio/ui";
import { DataTable } from "@pstdio/ui/data-table";
import type { listUsers } from "./deployed-directory";
import type { TableProps } from "./deployed-directory-view";

type Props = TableProps<Awaited<ReturnType<typeof listUsers.run>>["items"][number]>;
export function UsersTable({ rows, locale, t, actions }: Props) {
  const format = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const date = (value: string | null) => ({
    display: value ? format.format(new Date(value)) : "—",
    sortValue: value ?? "",
  });
  const data = rows.map(({ id, email, avatarUrl, provider, state, createdAt, lastSeenAt }) => ({
    email: {
      sortValue: email ?? "",
      display: (
        <HStack gap="sm">
          <Avatar.Root size="2xs" flexShrink={0} aria-hidden>
            <Avatar.Fallback name={email?.split("@")[0]?.replace(/[._-]/g, " ")} />
            {avatarUrl && <Avatar.Image src={avatarUrl} referrerPolicy="no-referrer" alt="" />}
          </Avatar.Root>
          <Text as="span" minW="0" overflowWrap="anywhere">
            {email ?? "—"}
          </Text>
        </HStack>
      ),
    },
    id,
    provider,
    state,
    createdAt: date(createdAt),
    lastSeenAt: date(lastSeenAt),
  }));
  return (
    <DataTable
      data={data}
      fullWidth
      isReadOnly
      selectionMode="none"
      toolbarActions={actions}
      getRowId={(row) => String(row.id)}
      defaultSettings={{ rowNumbers: false, wrapRows: true }}
      initialPageSize={Number.MAX_SAFE_INTEGER}
      compactHeaders={{
        email: t("cloud-workspaces.user-email", "Email"),
        id: t("cloud-workspaces.user-id", "User ID"),
        provider: t("cloud-workspaces.user-provider", "Provider"),
        state: t("cloud-workspaces.state", "State"),
        createdAt: t("cloud-workspaces.created-at", "Created at"),
        lastSeenAt: t("cloud-workspaces.user-last-seen", "Last seen"),
      }}
      columnTypes={{ createdAt: "date", lastSeenAt: "date" }}
      columnRenderers={{ state: { type: "badge" } }}
      contentPlaceholder={
        !rows.length ? <EmptyState title={t("cloud-workspaces.users-empty", "No user accounts.")} /> : undefined
      }
    />
  );
}
