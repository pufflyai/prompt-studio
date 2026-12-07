import { contributionRefId } from "@pstdio/sdk/extensions";
import { Tooltip } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useEffect, useState } from "react";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { getDashboardSelectedProjectId } from "@/shared/app/project-context";
import { resolveLocalizableString } from "@/shared/extensions/extension-localization";
import { getCachedDashboardExtensionMetadata } from "@/shared/extensions/workbench-extension-contributions";
import { runUserAction, type WorkbenchPanelRenderInput } from "../../../workbench/model";
import { WorkbenchIcon } from "../../../workbench/shell/shared/icon";
import { useWorkbenchStore } from "../../../workbench/shell/shared/use-workbench-store";

const placementRank = { first: 0, default: 1, last: 2 } as const;

// Renders extension activity items natively: an icon column that executes the
// declared command on click. No webview is involved, so the rail paints with the
// rest of the chrome.
export const ExtensionActivityRailWidget = (props: { input: WorkbenchPanelRenderInput }) => {
  const { input } = props;
  const workbench = input.workbench;
  const [activeModeId, setActiveModeId] = useState(workbench.modes.getActiveModeId());

  useEffect(() => {
    const subscription = workbench.modes.onDidChangeActive(() => {
      setActiveModeId(workbench.modes.getActiveModeId());
    });
    return () => subscription.dispose();
  }, [workbench]);

  const edge = useWorkbenchStore(workbench.layout.store, () => workbench.shell.getArrangement().activity);
  const horizontal = edge === "top" || edge === "bottom";
  const projectId = getDashboardSelectedProjectId(workbench);
  const items = (getCachedDashboardExtensionMetadata(projectId)?.activityItems ?? [])
    .filter((item) => Boolean(activeModeId && item.modes.some((mode) => contributionRefId(mode) === activeModeId)))
    .sort((a, b) => placementRank[a.placement ?? "default"] - placementRank[b.placement ?? "default"]);

  return (
    <nav
      aria-label="Activity"
      className="dashboard-row"
      style={{
        flexDirection: horizontal ? "row" : "column",
        gap: "var(--pstdio-space-xs)",
        padding: "var(--pstdio-space-lg)",
        height: "100%",
      }}
    >
      {items.map((item) => {
        const title = resolveLocalizableString(
          item.title,
          item.extensionId,
          undefined,
          getRuntimeCollections(),
          projectId,
        );
        return (
          <Tooltip key={item.id} content={title} positioning={{ placement: horizontal ? "bottom" : "right" }}>
            <SdkButton
              aria-label={title}
              data-variant="ghost"
              data-size="sm"
              onClick={() =>
                void runUserAction(workbench, title, () =>
                  workbench.commands.executeCommand(contributionRefId(item.command), item.params),
                )
              }
            >
              <WorkbenchIcon name={item.icon} size={18} />
            </SdkButton>
          </Tooltip>
        );
      })}
    </nav>
  );
};
