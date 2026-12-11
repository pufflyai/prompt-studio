import { Badge, HStack, Text } from "@chakra-ui/react";
import { Switch } from "@pstdio/ui";
import { useState } from "react";
import { CloudIcon } from "../../src/cloud-label";
import { extensions } from "./fixtures";
import { TeamTable } from "./team-table";

export const ManagedExtensionRows = ({ owner }: { owner: boolean }) => {
  const [required, setRequired] = useState(["pstdio.notes", "pstdio.planner"]);
  return (
    <TeamTable
      title="Managed extensions"
      hiddenColumns={["id"]}
      defaultSettings={{ hiddenColumns: ["Description"] }}
      groupableColumns={["Publisher", "Required"]}
      data={extensions.map((row) => ({
        id: row.id,
        Extension: {
          display: (
            <HStack gap="sm">
              <CloudIcon name={row.icon} />
              <Text textStyle="label/S/medium" truncate>
                {row.name}
              </Text>
            </HStack>
          ),
          sortValue: row.name,
        },
        Version: row.version,
        Publisher: {
          display: (
            <Badge variant="chip" size="sm">
              <CloudIcon name="blocks" compact />
              {row.publisher}
            </Badge>
          ),
          sortValue: row.publisher,
        },
        Required: {
          display: (
            <Switch
              size="sm"
              checked={required.includes(row.id)}
              disabled={!owner}
              aria-label={`Require ${row.name} in team projects`}
              onCheckedChange={({ checked }) =>
                setRequired(checked ? [...required, row.id] : required.filter((id) => id !== row.id))
              }
            />
          ),
          sortValue: required.includes(row.id),
        },
        Description: row.description,
      }))}
      getRowId={(row) => String(row.id)}
    />
  );
};
