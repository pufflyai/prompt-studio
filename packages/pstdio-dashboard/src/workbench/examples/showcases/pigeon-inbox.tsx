import { Button as SdkButton } from "@ui-sdk/react/button";
import type { WorkbenchPanelRenderInput } from "../../model";
import { WorkbenchIcon } from "../../shell/shared/icon";
import { pigeonThreads } from "./pigeon-data";
import { selectPigeonThread } from "./pigeon-pages";
import { pigeonStore } from "./pigeon-state";
import { initials, useShowcaseStore } from "./showcase-store";

export const PigeonInbox = (props: { input: WorkbenchPanelRenderInput }) => {
  const state = useShowcaseStore(pigeonStore);
  const threads = pigeonThreads.filter(
    (thread) =>
      !state.archivedIds.includes(thread.id) &&
      `${thread.sender} ${thread.subject} ${thread.preview}`.toLowerCase().includes(state.query.toLowerCase()),
  );
  return (
    <div
      className="dashboard-stack"
      style={{ gap: 0, height: "100%", overflow: "hidden", backgroundColor: "var(--ui-background)" }}
    >
      <div
        className="dashboard-row"
        style={{
          gap: "var(--ui-spacing)",
          paddingInline: "var(--pstdio-space-2xl)",
          paddingBlock: "var(--pstdio-space-xl)",
          justifyContent: "space-between",
          borderBottomWidth: "1px",
          borderBottomStyle: "solid",
          borderColor: "var(--pstdio-border-subtle)",
        }}
      >
        <div className="dashboard-stack" style={{ gap: 0 }}>
          <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
            Inbox
          </p>
          <p className="dashboard-text-small" style={{ color: "var(--ui-muted-foreground)", fontWeight: 400 }}>
            {threads.length} conversations
          </p>
        </div>
        <div className="dashboard-row" style={{ gap: "var(--ui-spacing)" }}>
          <SdkButton aria-label="Refresh inbox" data-size="sm" data-variant="ghost">
            <WorkbenchIcon name="RefreshCw" />
          </SdkButton>
          <SdkButton aria-label="More inbox actions" data-size="sm" data-variant="ghost">
            <WorkbenchIcon name="MoreVertical" />
          </SdkButton>
        </div>
      </div>
      <div className="dashboard-stack" style={{ gap: 0, overflowY: "auto" }}>
        {threads.map((thread) => (
          <div className="dashboard-row pigeon-thread" key={thread.id} data-unread={thread.unread || undefined}>
            <SdkButton
              aria-label={thread.starred ? `Unstar ${thread.subject}` : `Star ${thread.subject}`}
              data-size="xs"
              data-variant="ghost"
              onClick={(event) => event.stopPropagation()}
            >
              <WorkbenchIcon name="Star" color={thread.starred ? "fg.warning" : "fg.subtle"} />
            </SdkButton>
            <SdkButton
              className="showcase-row-primary"
              aria-label={`Open message: ${thread.subject}`}
              data-size="xs"
              data-variant="ghost"
              onClick={(event) => {
                event.stopPropagation();
                selectPigeonThread(props.input.workbench, thread.id);
              }}
            >
              <WorkbenchIcon name="MailOpen" />
            </SdkButton>
            <div
              style={{
                width: "calc(var(--ui-spacing) * 9)",
                height: "calc(var(--ui-spacing) * 9)",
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
            <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)", minWidth: 0, flex: "1" }}>
              <div className="dashboard-row" style={{ gap: "var(--ui-spacing)" }}>
                <p
                  className="dashboard-text-small pigeon-thread-label"
                  style={{ flex: 1, fontWeight: thread.unread ? 600 : 400 }}
                >
                  {thread.sender}
                </p>
                <p className="dashboard-text-caption" style={{ color: "var(--ui-muted-foreground)", fontWeight: 400 }}>
                  {thread.time}
                </p>
              </div>
              <p className="dashboard-text-small pigeon-thread-label" style={{ fontWeight: thread.unread ? 600 : 400 }}>
                {thread.subject}
              </p>
              <p
                className="dashboard-text-small"
                style={{
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  color: "var(--ui-muted-foreground)",
                  fontWeight: 400,
                }}
              >
                {thread.preview}
              </p>
            </div>
          </div>
        ))}
        {threads.length === 0 ? (
          <div className="dashboard-stack" style={{ alignItems: "center", paddingBlock: "3rem" }}>
            <WorkbenchIcon name="Inbox" size={30} color="fg.muted" />
            <p style={{ color: "var(--ui-muted-foreground)" }}>Your inbox is clear.</p>
          </div>
        ) : null}
      </div>
    </div>
  );
};
