import { Box, Table, Text } from "@chakra-ui/react";
import { EmptyState } from "@pstdio/ui";
import { useState } from "react";
import { Button } from "../../src/button";
import { CloudIcon } from "../../src/cloud-label";
import type { Person, projects } from "./fixtures";
import { TeamProjectSharing } from "./team-project-sharing";

interface TeamProjectRowsProps {
  rows: typeof projects;
  people: Person[];
  query: string;
  change: (id: string, userIds: string[]) => void;
}
export const TeamProjectRows = ({ rows, people, query, change }: TeamProjectRowsProps) => {
  const [selected, setSelected] = useState<string>();
  const project = rows.find((row) => row.id === selected);
  const filtered = rows.filter((row) => row.name.toLowerCase().includes(query.toLowerCase()));
  return (
    <>
      <Table.Root size="sm" variant="line">
        <Table.Header>
          <Table.Row>
            <Table.ColumnHeader>Project</Table.ColumnHeader>
            <Table.ColumnHeader w="1/4">Access</Table.ColumnHeader>
            <Table.ColumnHeader w="12">
              <Box srOnly>Open</Box>
            </Table.ColumnHeader>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {filtered.map((row) => (
            <Table.Row key={row.id}>
              <Table.Cell py="md">
                <Button size="sm" variant="ghost" onClick={() => setSelected(row.id)}>
                  <CloudIcon name="folder" />
                  {row.name}
                </Button>
              </Table.Cell>
              <Table.Cell>
                <Text color="fg.muted" textStyle="label/M/regular">
                  {row.userIds.length} members
                </Text>
              </Table.Cell>
              <Table.Cell>
                <Button
                  size="xs"
                  variant="ghost"
                  aria-label={`Manage access to ${row.name}`}
                  onClick={() => setSelected(row.id)}
                >
                  <CloudIcon name="chevron-right" />
                </Button>
              </Table.Cell>
            </Table.Row>
          ))}
        </Table.Body>
      </Table.Root>
      {!filtered.length && <EmptyState title="No projects found" description="Try another project name." />}
      {project && (
        <TeamProjectSharing
          key={project.id}
          project={project}
          people={people}
          close={() => setSelected(undefined)}
          change={change}
        />
      )}
    </>
  );
};
