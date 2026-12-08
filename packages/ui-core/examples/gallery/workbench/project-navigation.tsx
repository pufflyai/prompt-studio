import { type NavigationItem, NavigationTree } from "@pstdio/ui-core/components";
import { WorkbenchNavigation } from "@pstdio/ui-core/workbench";
import { CircleHelp, Files, Home, MessageSquare, NotebookPen, PanelsTopLeft, Settings } from "lucide-react";
import type { ReactNode } from "react";

const header: NavigationItem[] = [{ value: "home", label: "Home", icon: <Home aria-hidden="true" /> }];

const primary: NavigationItem[] = [
  { value: "notes", label: "Notes", icon: <NotebookPen aria-hidden="true" /> },
  { value: "sessions", label: "Sessions", icon: <MessageSquare aria-hidden="true" /> },
  { value: "files", label: "Files", icon: <Files aria-hidden="true" /> },
  { value: "workspace", label: "Workspaces", icon: <PanelsTopLeft aria-hidden="true" /> },
];

const footer: NavigationItem[] = [
  { value: "help", label: "Help", icon: <CircleHelp aria-hidden="true" /> },
  { value: "settings", label: "Settings", icon: <Settings aria-hidden="true" /> },
];

export type ProjectSection = "home" | "resources" | "files" | "workspace" | "settings";
interface ProjectNavigationProps {
  section: ProjectSection;
  onHome: () => void;
  onNotes: () => void;
  onChat: () => void;
  onFiles: () => void;
  onWorkspace: () => void;
  onSettings: () => void;
  onBrowse: () => void;
  onHelp: () => void;
  children: ReactNode;
}

export const ProjectNavigation = (props: ProjectNavigationProps) => {
  const { section, onHome, onNotes, onChat, onFiles, onWorkspace, onSettings, onBrowse, onHelp, children } = props;
  const actions: Record<string, () => void> = {
    home: onHome,
    notes: onNotes,
    sessions: onChat,
    files: onFiles,
    workspace: onWorkspace,
    help: onHelp,
    settings: onSettings,
  };
  const select = (value: string) => actions[value]?.();

  return (
    <WorkbenchNavigation
      label="Project navigation"
      searchLabel="Search"
      backLabel="Back to project"
      detailLabel="Resources navigation"
      returnTo="notes"
      detailOpen={section === "resources"}
      onSearch={onBrowse}
      onBack={onHome}
      header={<NavigationTree label="Project shortcuts" items={header} value={section} onSelect={select} flat />}
      primary={
        <NavigationTree
          label="Project pages"
          items={primary}
          value={section}
          onSelect={select}
          reorderable
          flat
          groupStarts={[2]}
        />
      }
      detail={children}
      footer={
        <NavigationTree label="Project tools" items={footer} value={section} onSelect={select} reorderable flat />
      }
    />
  );
};
