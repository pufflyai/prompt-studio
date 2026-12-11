import { HStack, Stack, Text } from "@chakra-ui/react";
import { Checkbox, EmptyState } from "@pstdio/ui";
import { ParamEditor } from "@pstdio/ui/param-editor";
import { useState } from "react";
import { CloudIcon } from "../../src/cloud-label";
import { extensions } from "./fixtures";

export const ManagedExtensionRows = ({ owner, query }: { owner: boolean; query: string }) => {
  const [required, setRequired] = useState(["pstdio.notes", "pstdio.planner"]);
  const rows = extensions.filter((row) => row.name.toLowerCase().includes(query.toLowerCase()));
  return (
    <Stack gap="lg">
      <Text color="fg.muted" textStyle="label/M/regular">
        Required extensions are installed automatically in every team project.
        {!owner && " Only the owner can change them."}
      </Text>
      <ParamEditor
        params={rows.map((row) => ({
          id: row.id,
          type: "property" as const,
          name: row.name,
          value: (
            <HStack gap="md">
              <CloudIcon name={row.icon} />
              <Text color="fg.muted" textStyle="label/S/regular">
                {row.version}
              </Text>
              <Checkbox
                checked={required.includes(row.id)}
                disabled={!owner}
                onCheckedChange={({ checked }) =>
                  setRequired(checked ? [...required, row.id] : required.filter((id) => id !== row.id))
                }
              >
                Required
              </Checkbox>
            </HStack>
          ),
        }))}
      />
      {!rows.length && <EmptyState title="No extensions found" description="Try another extension name." />}
      <Text color="fg.muted" textStyle="label/S/regular">
        Available from the current project. Changes apply across this team’s projects.
      </Text>
    </Stack>
  );
};
