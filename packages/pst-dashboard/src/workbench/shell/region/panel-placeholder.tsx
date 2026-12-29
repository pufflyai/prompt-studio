import { contributionRefId, pagePlaceholderView } from "@pstdio/sdk/extensions";
import { type ReactNode, useContext } from "react";
import type { WorkbenchCore, WorkbenchPanelRegion } from "../../model";
import { PageViewOwnerContext } from "../../renderers/use-page-params";
import { usePanelPolicy } from "../shared/use-panel-policy";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { ViewActivityContext, ViewPreviewContext } from "../shared/view-activity-context";
import { EmptyPanel } from "./empty-panel";
import { WorkbenchWidgetHost } from "./widget-host";

interface PanelPlaceholderProps {
  workbench: WorkbenchCore;
  region: WorkbenchPanelRegion;
  fallback?: ReactNode;
}

export const PanelPlaceholder = (props: PanelPlaceholderProps) => {
  const { workbench, region, fallback } = props;
  const policy = usePanelPolicy(workbench, region);
  const active = useContext(ViewActivityContext);
  const preview = useContext(ViewPreviewContext);
  const pageState = useWorkbenchStore(workbench.pages.store, (state) => (region === "main" ? state : undefined));
  const page = pageState?.activePageId ? pageState.pages[pageState.activePageId] : undefined;
  const empty = region === "main" ? pagePlaceholderView(page?.empty) : undefined;
  if (!empty)
    return (
      fallback ??
      (region !== "main" && policy.acceptsTabs && (active || preview) ? (
        <EmptyPanel workbench={workbench} region={region} />
      ) : null)
    );
  return (
    <PageViewOwnerContext value={pageState?.activePageId}>
      <WorkbenchWidgetHost
        workbench={workbench}
        region="main"
        placement={{
          widgetId: "workbench.empty-page",
          contributionId: "workbench.empty-page",
          viewId: contributionRefId(empty),
          closable: false,
          resource: pageState?.location?.resource,
        }}
      />
    </PageViewOwnerContext>
  );
};
