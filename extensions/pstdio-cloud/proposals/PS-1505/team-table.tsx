import { Avatar, HStack, Text } from "@chakra-ui/react";
import { DEFAULT_DATA_TABLE_SETTINGS } from "@pstdio/sdk/extensions";
import { DataTable, type DataTableProps } from "@pstdio/ui/data-table";
import { createContext, type ReactNode, useContext, useId } from "react";
import type { Person } from "./fixtures";

export const TeamTableSearch = createContext<DataTableProps["search"]>(undefined);

export const TeamTable = ({ title, ...props }: DataTableProps & { title: string }) => {
  const instance = useId();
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
      toolbarStorageKey={`ps1505-${title}-${instance}`}
      defaultSettings={settings}
    />
  );
};

export const MemberCell = ({
  person,
  current,
  children,
}: {
  person: Person;
  current?: boolean;
  children: ReactNode;
}) => (
  <HStack gap="sm" minW="0">
    <Avatar.Root size="2xs">
      <Avatar.Fallback name={person.name} />
    </Avatar.Root>
    <Text textStyle="label/S/regular" truncate>
      {children}
      {current ? " (you)" : ""}
    </Text>
  </HStack>
);
