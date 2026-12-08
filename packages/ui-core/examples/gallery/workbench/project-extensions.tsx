import { ExtensionList, type ExtensionListEntry } from "@pstdio/ui-core/components";
import { type PageHistory, Panel, WorkbenchBody, WorkbenchPageHeader } from "@pstdio/ui-core/workbench";
import { GalleryHorizontalEnd, Kanban, NotebookPen, Terminal } from "lucide-react";
import { useState } from "react";

const installed: ExtensionListEntry[] = [
  {
    id: "pstdio.canvas",
    name: "UI Canvas",
    description: "Browse and inspect interactive component previews.",
    icon: <GalleryHorizontalEnd aria-hidden="true" />,
    enabled: true,
    source: "Project",
  },
  {
    id: "pstdio.planner",
    name: "Project Planner",
    description: "Track tickets, plans, and project work.",
    icon: <Kanban aria-hidden="true" />,
    enabled: true,
    source: "Project",
  },
  {
    id: "pstdio.notes",
    name: "Notes",
    description: "Keep release and handoff notes.",
    icon: <NotebookPen aria-hidden="true" />,
    enabled: true,
    source: "Project",
  },
  {
    id: "pstdio.codex",
    name: "Codex",
    description: "Connect Codex to project sessions.",
    icon: <Terminal aria-hidden="true" />,
    enabled: true,
    source: "Global",
  },
  {
    id: "pstdio.open-code",
    name: "OpenCode",
    description: "Connect OpenCode to project sessions.",
    icon: <Terminal aria-hidden="true" />,
    enabled: false,
    source: "Global",
  },
];

export const useProjectExtensions = () => {
  const [extensions, setExtensions] = useState(installed);
  return {
    extensions,
    onEnabledChange: (id: string, enabled: boolean) =>
      setExtensions((current) => current.map((entry) => (entry.id === id ? { ...entry, enabled } : entry))),
  };
};

export const ProjectExtensions = ({
  history,
  list,
}: {
  history: PageHistory;
  list: ReturnType<typeof useProjectExtensions>;
}) => (
  <Panel
    aria-label="Main panel"
    tabRegion="main"
    header={<WorkbenchPageHeader {...history}>Extensions</WorkbenchPageHeader>}
  >
    <WorkbenchBody label="Extensions content">
      <ExtensionList {...list} />
    </WorkbenchBody>
  </Panel>
);
