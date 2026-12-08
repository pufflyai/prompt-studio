import type { MonacoThemeData, ThemeMode } from "@pstdio/ui-core/theme";
import { relocateFilePath } from "@pstdio/ui-core/workbench";
import { type ComponentProps, useState } from "react";
import { ProjectExtensions, useProjectExtensions } from "./project-extensions";
import { ProjectHome } from "./project-home";
import type { ProjectSection } from "./project-navigation";
import { ProjectSettings } from "./project-settings";
import type { Pane } from "./workbench-model";
import { WorkbenchPane } from "./workbench-pane";
import { useWorkspaceFiles } from "./workspace-files";
import { WorkspacePage } from "./workspace-page";

type MainRegion = Omit<ComponentProps<typeof WorkbenchPane>, "onCreate" | "onSelectResource">;
type WorkspaceView = Pick<ComponentProps<typeof WorkspacePage>, "tab" | "onTabChange">;

interface WorkspaceMainProps {
  section: ProjectSection;
  region: MainRegion;
  themeMode: ThemeMode;
  editorTheme: MonacoThemeData;
  onEditResource: (id: string, text: string) => void;
  onOpen: (id: string) => void;
  onBrowse: () => void;
  onCreate: (pane: Pane) => void;
  onBuild: (prompt: string) => void;
  onOpenReview: () => void;
  settings: Omit<ComponentProps<typeof ProjectSettings>, "canGoBack" | "canGoForward" | "onHistory">;
  workspace: WorkspaceView;
}

export const WorkspaceMain = (props: WorkspaceMainProps) => {
  const {
    section,
    region,
    themeMode,
    editorTheme,
    onEditResource,
    onOpen,
    onBrowse,
    onCreate,
    onBuild,
    onOpenReview,
    settings,
    workspace,
  } = props;
  const { canGoBack, canGoForward, onHistory, resources } = region;
  const history = { canGoBack, canGoForward, onHistory };
  const [selectedFile, setSelectedFile] = useState("notes/release-notes.md");
  const [selectedChange, setSelectedChange] = useState("notes/release-notes.md");
  const files = useWorkspaceFiles(resources, onEditResource);
  const extensions = useProjectExtensions();

  switch (section) {
    case "home":
      return (
        <ProjectHome
          {...history}
          resources={resources}
          themeMode={themeMode}
          onOpen={(id) => (id === "session" ? onOpenReview() : onOpen(id))}
          onBuild={onBuild}
        />
      );
    case "extensions":
      return <ProjectExtensions history={history} list={extensions} />;
    case "settings":
      return <ProjectSettings {...history} {...settings} />;
    case "files":
    case "workspace":
      return (
        <WorkspacePage
          {...history}
          {...workspace}
          standalone={section === "files"}
          editorTheme={editorTheme}
          files={files.entries}
          directories={files.directories}
          selectedFile={selectedFile}
          onSelectFile={setSelectedFile}
          selectedChange={selectedChange}
          onSelectChange={setSelectedChange}
          onEditFile={files.onEdit}
          onMoveFile={(path, destination) => {
            files.onMove(path, destination);
            setSelectedFile((current) => relocateFilePath(current, path, destination));
            setSelectedChange((current) => relocateFilePath(current, path, destination));
          }}
        />
      );
    case "resources":
      return <WorkbenchPane {...region} onCreate={onCreate} onSelectResource={onBrowse} />;
  }
};
