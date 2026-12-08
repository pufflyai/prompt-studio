import type { MonacoThemeData } from "@pstdio/ui-core/theme";
import {
  DiffBrowser,
  type FileBrowserEntry,
  FileEditor,
  type PageHistory,
  Panel,
  WorkbenchPageHeader,
  WorkbenchViewTabs,
} from "@pstdio/ui-core/workbench";
import { FileDiff, Files } from "lucide-react";

export type WorkspaceTab = "files" | "diff";

interface WorkspacePageProps extends PageHistory {
  tab: WorkspaceTab;
  onTabChange: (tab: WorkspaceTab) => void;
  standalone: boolean;
  files: readonly FileBrowserEntry[];
  directories: readonly string[];
  selectedFile: string;
  onSelectFile: (path: string) => void;
  selectedChange: string;
  onSelectChange: (path: string) => void;
  onEditFile: (path: string, text: string) => void;
  onMoveFile: (path: string, destination: string) => void;
  editorTheme: MonacoThemeData;
}

export const WorkspacePage = (props: WorkspacePageProps) => {
  const {
    canGoBack,
    canGoForward,
    onHistory,
    tab,
    onTabChange,
    standalone,
    files,
    directories,
    selectedFile,
    onSelectFile,
    selectedChange,
    onSelectChange,
    onEditFile,
    onMoveFile,
    editorTheme,
  } = props;
  const explorer = (
    <FileEditor
      files={files}
      directories={directories}
      selected={selectedFile}
      onSelect={onSelectFile}
      onEdit={onEditFile}
      onMove={onMoveFile}
      theme={editorTheme}
    />
  );

  return (
    <Panel
      aria-label="Main panel"
      tabRegion="main"
      header={
        <WorkbenchPageHeader {...{ canGoBack, canGoForward, onHistory }}>
          {standalone ? "Files" : "Default workspace"}
        </WorkbenchPageHeader>
      }
    >
      {standalone ? (
        explorer
      ) : (
        <WorkbenchViewTabs
          label="Workspace views"
          value={tab}
          onValueChange={(value) => onTabChange(value === "diff" ? "diff" : "files")}
          tabs={[
            { value: "files", label: "Files", icon: <Files aria-hidden="true" />, content: explorer },
            {
              value: "diff",
              label: "Diff",
              icon: <FileDiff aria-hidden="true" />,
              content: <DiffBrowser files={files} selected={selectedChange} onSelect={onSelectChange} />,
            },
          ]}
        />
      )}
    </Panel>
  );
};
