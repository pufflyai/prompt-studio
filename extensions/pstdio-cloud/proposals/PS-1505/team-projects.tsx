import { EmptyState } from "@pstdio/ui";
import { useState } from "react";
import { Button } from "../../src/button";
import { CloudIcon } from "../../src/cloud-label";
import type { Person, projects } from "./fixtures";
import { TeamProjectSharing } from "./team-project-sharing";
import { TeamTable } from "./team-table";

interface TeamProjectRowsProps {
  rows: typeof projects;
  people: Person[];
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
export const TeamProjectRows = ({ rows, people, change }: TeamProjectRowsProps) => {
  const [selected, setSelected] = useState<string>();
  const labelled = labelProjects(rows);
  const project = labelled.find((row) => row.id === selected);
  return (
    <>
      <TeamTable
        title="Projects"
        data={labelled.map((row) => ({
          id: row.id,
          Project: row.label,
          Members: {
            display: (
              <Button
                size="2xs"
                variant="ghost"
                aria-label={`Manage members for ${row.label}`}
                onClick={() => setSelected(row.id)}
              >
                <CloudIcon name="users" />
                Manage members
              </Button>
            ),
            sortValue: "Manage members",
          },
        }))}
        getRowId={(row) => String(row.id)}
        hiddenColumns={["id"]}
        columnTypes={{ Project: "string", Members: "string" }}
        contentPlaceholder={
          rows.length ? undefined : (
            <EmptyState title="No projects" description="Projects shared with this team appear here." />
          )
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
