import { HStack } from "@chakra-ui/react";
import { SearchableMenu } from "@pstdio/ui";
import { type ReactNode, useState } from "react";
import { Button } from "../../src/button";
import type { Person, projects } from "./fixtures";
import { TeamProjectSharing } from "./team-project-sharing";
import { MemberCell, TeamTable } from "./team-table";

interface TeamProjectRowsProps {
  rows: typeof projects;
  people: Person[];
  userId: string;
  actions?: ReactNode;
  change: (id: string, userIds: string[]) => void;
}
const labelProjects = (rows: typeof projects) => {
  const reserved = new Set(rows.map((project) => project.name));
  const counts = new Map<string, number>();
  for (const project of rows) counts.set(project.name, (counts.get(project.name) ?? 0) + 1);
  return rows.map((project) => {
    if (counts.get(project.name) === 1) return { ...project, label: project.name };
    let number = 1;
    while (reserved.has(`${project.name} (${number})`)) number++;
    const label = `${project.name} (${number})`;
    reserved.add(label);
    return { ...project, label };
  });
};

export const TeamProjectRows = ({ rows, people, userId, actions, change }: TeamProjectRowsProps) => {
  const [selected, setSelected] = useState<string>();
  const labelled = labelProjects(rows);
  const project = labelled.find((row) => row.id === selected);
  const data = labelled.flatMap((project) =>
    people
      .filter((person) => project.userIds.includes(person.userId))
      .map((person) => ({
        id: `${project.id}:${person.userId}`,
        projectId: project.id,
        Project: project.label,
        Member: {
          display: (
            <MemberCell person={person} current={person.userId === userId}>
              {person.name}
            </MemberCell>
          ),
          sortValue: person.name,
        },
        Handle: `@${person.handle}`,
        Role: person.role === "owner" ? "Owner" : "Member",
      })),
  );
  return (
    <>
      <TeamTable
        title="Projects"
        data={data}
        getRowId={(row) => String(row.id)}
        hiddenColumns={["id", "projectId"]}
        columnTypes={{ Project: "string", Member: "string", Handle: "string", Role: "string" }}
        defaultSettings={{ grouping: "Project", columnOrder: ["Member", "Handle", "Role", "Project"] }}
        groupableColumns={["Project", "Role"]}
        getRowActions={(row) => [{ label: "Project access…", onSelect: () => setSelected(String(row.projectId)) }]}
        toolbarActions={
          <HStack gap="xs">
            {rows.length > 0 && (
              <SearchableMenu
                trigger={
                  <Button size="2xs" variant="ghost">
                    Project access
                  </Button>
                }
                items={labelled.map((row) => ({ id: row.id, label: row.label, onSelect: () => setSelected(row.id) }))}
                searchPlaceholder="Search projects"
                emptyState="No projects"
              />
            )}
            {actions}
          </HStack>
        }
      />
      {project && (
        <TeamProjectSharing
          key={project.id}
          project={{ ...project, name: project.label }}
          people={people}
          close={() => setSelected(undefined)}
          change={change}
        />
      )}
    </>
  );
};
