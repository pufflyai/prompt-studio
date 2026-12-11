import { Avatar, HStack, Text } from "@chakra-ui/react";
import { DEFAULT_DATA_TABLE_SETTINGS } from "@pstdio/sdk/extensions";
import { DataTable, type DataTableProps } from "@pstdio/ui/data-table";
import { type ReactNode, useId } from "react";
import type { Person } from "./fixtures";

export const TeamTable = ({ title, ...props }: DataTableProps & { title: string }) => {
  const instance = useId();
  const settings = { ...DEFAULT_DATA_TABLE_SETTINGS, rowNumbers: false, ...props.defaultSettings };
  return (
    <DataTable
      {...props}
      noBorder
      fullWidth
      selectionMode="none"
      initialPageSize={50}
      toolbarStorageKey={`ps1505-${title}-${instance}`}
      defaultSettings={settings}
      defaultViews={[{ id: "all", title, settings, filter: { conjunction: "and", rules: [] }, sorts: [] }]}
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
