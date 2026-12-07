import { Text } from "@chakra-ui/react";
import { Badge } from "@pstdio/ui-core/components";
import { Button as SdkButton } from "@ui-sdk/react/button";
import type { WorkbenchPanelRenderInput } from "../../model";
import { WorkbenchIcon } from "../../shell/shared/icon";
import { pigeonThreads } from "./pigeon-data";
import { pigeonStore } from "./pigeon-state";
import { initials, usePageSelection, useShowcaseStore } from "./showcase-store";

export const PigeonReadingPane = (props: { input: WorkbenchPanelRenderInput }) => {
  const { input } = props;
  const state = useShowcaseStore(pigeonStore);
  const selected = usePageSelection(input.workbench);
  const thread = pigeonThreads.find((item) => item.id === selected);
  if (!thread) return null;
  const archive = () => {
    pigeonStore.setState({ archivedIds: [...state.archivedIds, thread.id] });
    input.workbench.pageLocations.updateParams({ selection: null });
  };
  return (
    <div
      className="dashboard-stack"
      style={{ gap: "var(--pstdio-space-2xl)", height: "100%", overflowY: "auto", padding: "var(--pstdio-space-2xl)" }}
    >
      <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", justifyContent: "space-between" }}>
        <div className="dashboard-row" style={{ gap: "var(--ui-spacing)" }}>
          <SdkButton
            aria-label="Back to inbox"
            data-size="sm"
            data-variant="ghost"
            onClick={() => input.workbench.pageLocations.updateParams({ selection: null })}
          >
            <WorkbenchIcon name="ArrowLeft" />
          </SdkButton>
          <SdkButton aria-label="Archive thread" data-size="sm" data-variant="ghost" onClick={archive}>
            <WorkbenchIcon name="Archive" />
          </SdkButton>
        </div>
        <div className="dashboard-row" style={{ gap: "var(--ui-spacing)" }}>
          <SdkButton aria-label="Previous thread" data-size="sm" data-variant="ghost">
            <WorkbenchIcon name="ChevronLeft" />
          </SdkButton>
          <SdkButton aria-label="Next thread" data-size="sm" data-variant="ghost">
            <WorkbenchIcon name="ChevronRight" />
          </SdkButton>
        </div>
      </div>
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
        <div style={{ display: "flex", alignItems: "start", gap: "var(--ui-spacing)" }}>
          <p className="dashboard-label-title" style={{ flex: "1", fontWeight: 600 }}>
            {thread.subject}
          </p>
          <Badge tone="primary">Inbox</Badge>
        </div>
        <div className="dashboard-row" style={{ gap: "var(--ui-spacing)" }}>
          <div
            style={{
              width: "calc(var(--ui-spacing) * 10)",
              height: "calc(var(--ui-spacing) * 10)",
              borderRadius: "9999px",
              backgroundColor: "var(--ui-muted)",
              display: "grid",
              placeItems: "center",
            }}
          >
            <p className="dashboard-text-caption" style={{ fontWeight: 600 }}>
              {initials(thread.sender)}
            </p>
          </div>
          <div className="dashboard-stack" style={{ gap: 0, flex: "1" }}>
            <p className="dashboard-text-small" style={{ fontWeight: 600 }}>
              {thread.sender}
            </p>
            <p className="dashboard-text-caption" style={{ color: "var(--ui-muted-foreground)", fontWeight: 400 }}>
              to me
            </p>
          </div>
          <p className="dashboard-text-caption" style={{ color: "var(--ui-muted-foreground)", fontWeight: 400 }}>
            {thread.time}
          </p>
        </div>
      </div>
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
        {thread.body.map((paragraph) => (
          <Text key={paragraph} textStyle="paragraph/M/regular" lineHeight="tall">
            {paragraph}
          </Text>
        ))}
      </div>
      <div className="dashboard-row" style={{ gap: "var(--ui-spacing)" }}>
        <SdkButton data-variant="outline">
          <WorkbenchIcon name="Reply" />
          Reply
        </SdkButton>
        <SdkButton data-variant="outline">
          <WorkbenchIcon name="Forward" />
          Forward
        </SdkButton>
      </div>
    </div>
  );
};
