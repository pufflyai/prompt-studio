import { Breadcrumb } from "@pstdio/ui-core/components";
import type { ThemeMode } from "@pstdio/ui-core/theme";
import {
  type PageHistory,
  Panel,
  WorkbenchHome,
  WorkbenchPageHeader,
  WorkbenchShortcuts,
} from "@pstdio/ui-core/workbench";
import { Home } from "lucide-react";
import { HomeIdeas } from "./home-ideas";
import { ResourceIcon } from "./workbench-chrome";
import type { Resource } from "./workbench-model";

interface ProjectHomeProps extends PageHistory {
  resources: Resource[];
  themeMode: ThemeMode;
  onOpen: (id: string) => void;
  onBuild: (prompt: string) => void;
}

export const ProjectHome = (props: ProjectHomeProps) => {
  const { resources, themeMode, onOpen, onBuild, canGoBack, canGoForward, onHistory } = props;
  const recent = resources.filter(({ id }) => ["release", "session", "checklist"].includes(id));

  return (
    <Panel
      tabRegion="main"
      aria-label="Main panel"
      header={
        <WorkbenchPageHeader canGoBack={canGoBack} canGoForward={canGoForward} onHistory={onHistory}>
          <Breadcrumb label="Page path" items={[{ label: "Home", icon: <Home aria-hidden="true" /> }]} />
        </WorkbenchPageHeader>
      }
    >
      <WorkbenchHome label="Project Home" title="Welcome to Prompt Studio">
        <WorkbenchShortcuts
          title="Recently Used"
          items={recent.map(({ id, title, kind }) => ({
            id,
            label: title,
            icon: <ResourceIcon kind={kind} />,
          }))}
          onOpen={onOpen}
        />
        <HomeIdeas themeMode={themeMode} onBuild={onBuild} />
      </WorkbenchHome>
    </Panel>
  );
};
