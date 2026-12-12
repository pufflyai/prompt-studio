import { Avatar, HStack, Text } from "@chakra-ui/react";
import type { TeamMember } from "@pstdio/sdk/extensions";
import { DEFAULT_DATA_TABLE_SETTINGS } from "@pstdio/sdk/extensions";
import { DataTable, type DataTableProps } from "@pstdio/ui/data-table";
import { createContext, type ReactNode, useContext } from "react";
import { useCloudContext } from "./cloud-context";

export const TeamTableSearch = createContext<DataTableProps["search"]>(undefined);

export const TeamTable = ({ id, ...props }: DataTableProps & { id: string }) => {
  const search = useContext(TeamTableSearch);
  const settings = { ...DEFAULT_DATA_TABLE_SETTINGS, rowNumbers: false, ...props.defaultSettings };
  return (
    <DataTable
      {...props}
      showToolbar={false}
      search={search}
      noBorder
      fullWidth
      selectionMode="none"
      initialPageSize={50}
      toolbarStorageKey={`cloud-team-${id}`}
      defaultSettings={settings}
    />
  );
};

export const MemberCell = ({
  person,
  current,
  children,
}: {
  person: TeamMember;
  current?: boolean;
  children: ReactNode;
}) => {
  const { t } = useCloudContext();
  return (
    <HStack gap="sm" minW="0">
      <Avatar.Root size="2xs">
        <Avatar.Fallback name={person.name} />
      </Avatar.Root>
      <Text textStyle="label/S/regular" truncate>
        <Text as="span">{children}</Text>
        {current ? ` (${t("members.you", "you")})` : ""}
      </Text>
    </HStack>
  );
};
