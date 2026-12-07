import { Tag } from "@chakra-ui/react";
import { AlertMessage, PopoverHeader, ScrollArea } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Bell, TriangleAlert, X } from "lucide-react";
import { createElement, useLayoutEffect } from "react";
import type { WorkbenchCore } from "../../model";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { WorkbenchActionErrors } from "./action-errors";
import { useDismissedRecovery } from "./dismissed-recovery";
import { OperationProgressIndicator, OperationRecoveryItem, useOperationActivity } from "./operation-recovery";
import { isSystemNotice } from "./system-error-state";

export const systemActivityItemId = "workbench.system-activity";
const detailsViewId = `${systemActivityItemId}.details`;

export const useSystemActivityStatusItem = (workbench: WorkbenchCore, visible: boolean) => {
  const { summary, label, hasDismissedRecovery } = useSystemNotices(workbench);
  const hasNotices = Boolean(summary);
  useDismissedRecovery(workbench, hasDismissedRecovery);
  useLayoutEffect(() => {
    if (!visible || !hasNotices) return;
    const view = workbench.views.registerView({
      id: systemActivityItemId,
      title: "System activity",
      body: { kind: "react", render: () => <SystemNoticeIndicator workbench={workbench} /> },
    });
    const details = workbench.views.registerView({
      id: detailsViewId,
      title: "System notices",
      body: { kind: "react", render: () => <WorkbenchSystemNotices workbench={workbench} /> },
    });
    const item = workbench.statusBar.registerItem({
      id: systemActivityItemId,
      viewId: systemActivityItemId,
      popoverViewId: detailsViewId,
      system: true,
      slot: "leading",
    });
    return () => {
      item.dispose();
      details.dispose();
      view.dispose();
    };
  }, [workbench, visible, hasNotices]);
  return summary ? `${label}: ${summary.title}` : "";
};

const useSystemNotices = (workbench: WorkbenchCore) => {
  const notifications = useWorkbenchStore(workbench.notifications.store, (state) => state.notifications);
  const { pending, recovery, dismissProgress, dismissRecovery } = useOperationActivity(workbench);
  const notices = Object.values(notifications)
    .filter(isSystemNotice)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  const recoveryAlerts = recovery.filter((entry) => !entry.dismissed);
  const error = notices.find((notice) => notice.level === "error") ?? recoveryAlerts[0];
  const errorOnly = Boolean(error) && pending.length === 0 && notices.every((notice) => notice.level === "error");
  const normalLabel = notices.length ? "System notices" : "System activity";
  const summary = error ?? notices[0] ?? pending[0];
  return {
    notices,
    pending,
    recoveryAlerts,
    dismissProgress,
    dismissRecovery,
    summary,
    hasDismissedRecovery: recovery.length > recoveryAlerts.length,
    label: errorOnly ? "System errors" : normalLabel,
    error,
    errorOnly,
  };
};

const SystemNoticeIndicator = ({ workbench }: { workbench: WorkbenchCore }) => {
  const { summary, error } = useSystemNotices(workbench);
  if (summary && "showPending" in summary) return <OperationProgressIndicator title={summary.title} />;
  return (
    <div
      className="dashboard-row"
      style={{ gap: "var(--pstdio-space-md)", minWidth: 0, color: error ? "var(--pstdio-fg-error)" : undefined }}
    >
      {createElement(error ? TriangleAlert : Bell, {
        "aria-hidden": true,
        style: { width: 14, height: 14, flexShrink: 0 },
      })}
      <span
        className="dashboard-label-caption"
        style={{
          fontWeight: 500,
          maxWidth: "var(--pstdio-space-xs)",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {summary?.title}
      </span>
    </div>
  );
};

const WorkbenchSystemNotices = ({ workbench }: { workbench: WorkbenchCore }) => {
  const { notices, pending, recoveryAlerts, dismissProgress, dismissRecovery, label, error, errorOnly } =
    useSystemNotices(workbench);
  const count = notices.length + recoveryAlerts.length + pending.length;
  if (!count) return null;
  return (
    <>
      <PopoverHeader
        icon={createElement(error ? TriangleAlert : Bell, {
          "aria-hidden": true,
          style: { width: "1em", height: "1em", flexShrink: 0 },
        })}
        title={label}
        actions={
          <>
            <Tag.Root
              size="sm"
              variant="subtle"
              colorPalette={error ? "red" : "gray"}
              aria-label={`${count} ${label.toLowerCase()}`}
            >
              <Tag.Label>{count}</Tag.Label>
            </Tag.Root>
            <SdkButton
              data-size="xs"
              data-variant="ghost"
              onClick={() => {
                for (const notice of notices) workbench.notifications.dismiss(notice.id);
                for (const entry of pending) dismissProgress(entry.id);
                for (const entry of recoveryAlerts) dismissRecovery(entry.id);
              }}
            >
              Clear all
            </SdkButton>
          </>
        }
      />
      <ScrollArea
        minH="0"
        contentProps={{ paddingX: "sm", paddingBottom: "xs" }}
        viewportProps={{
          role: "region",
          "aria-label": errorOnly ? "System error list" : "System notice list",
          overscrollBehavior: "contain",
        }}
      >
        <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)", minWidth: 0 }}>
          {pending.map((entry) => (
            <div
              key={entry.id.description}
              className="dashboard-row"
              style={{ gap: "var(--ui-spacing)", justifyContent: "space-between" }}
            >
              <OperationProgressIndicator title={entry.title} />
              <SdkButton
                data-size="xs"
                data-variant="ghost"
                aria-label={`Dismiss ${entry.title}`}
                onClick={() => dismissProgress(entry.id)}
              >
                <X />
              </SdkButton>
            </div>
          ))}
          {recoveryAlerts.map((entry) => (
            <OperationRecoveryItem key={entry.id.description} workbench={workbench} entry={entry} />
          ))}
          {notices.map((notice) => (
            <AlertMessage
              key={notice.id}
              status={notice.level}
              title={notice.title}
              closeLabel={`Dismiss ${notice.title}`}
              onClose={() => workbench.notifications.dismiss(notice.id)}
              endElement={notice.actions?.map((action) => (
                <SdkButton
                  key={action.commandId}
                  onClick={() => {
                    const report = workbench.notifications.captureActionError(
                      action.title,
                      `system-errors.${notice.id}`,
                    );
                    void workbench.commands.executeCommand(action.commandId, action.args).catch(report);
                  }}
                >
                  {action.title}
                </SdkButton>
              ))}
            >
              <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)", minWidth: 0 }}>
                <p>{notice.message}</p>
                <WorkbenchActionErrors workbench={workbench} target={`system-errors.${notice.id}`} anchored={false} />
              </div>
            </AlertMessage>
          ))}
        </div>
      </ScrollArea>
    </>
  );
};
