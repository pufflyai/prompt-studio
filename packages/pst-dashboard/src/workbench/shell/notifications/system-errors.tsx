import { Button, HStack, Icon, IconButton, Stack, Tag, Text } from "@chakra-ui/react";
import { AlertMessage, ScopedPopover as Popover, PopoverHeader, ScrollArea } from "@pstdio/ui";
import { Bell, TriangleAlert, X } from "lucide-react";
import { useEffect, useLayoutEffect } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import { runUserAction, type WorkbenchCore } from "../../model";
import { workbenchReadNoticeDelayMs } from "../../model/registries/notifications/workbench-read-notice";
import { useWorkbenchConnection } from "../../renderers/workbench-connection-provider";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { WorkbenchActionErrors } from "./action-errors";
import {
  canReviewRecovery,
  OperationProgressIndicator,
  recoveryMessage,
  useOperationActivity,
} from "./operation-recovery";
import { recoverChangesCommandId, useRecoveryDialog } from "./recovery-dialog";
import { isSystemNotice } from "./system-error-state";

export const systemActivityItemId = "workbench.system-activity";
const detailsViewId = `${systemActivityItemId}.details`;

export const useSystemActivityStatusItem = (workbench: WorkbenchCore, visible: boolean) => {
  const { t: translate } = useWorkbenchTranslation();
  const connected = useWorkbenchConnection();
  useEffect(() => {
    if (connected) return;
    let id: string | undefined;
    const timer = setTimeout(() => {
      id = workbench.notifications.show({
        level: "warning",
        title: translate("connectionLost"),
        message: translate("reconnectingViews"),
      }).id;
    }, workbenchReadNoticeDelayMs);
    return () => {
      clearTimeout(timer);
      if (id) workbench.notifications.dismiss(id);
    };
  }, [workbench, connected, translate]);
  const { summary, label, hasRecovery } = useSystemNotices(workbench);
  const hasNotices = Boolean(summary);
  useRecoveryDialog(workbench, hasRecovery);
  useLayoutEffect(() => {
    if (!visible || !hasNotices) return;
    const view = workbench.views.registerView({
      id: systemActivityItemId,
      title: translate("systemActivity"),
      body: { kind: "react", render: () => <SystemNoticeIndicator workbench={workbench} /> },
    });
    const details = workbench.views.registerView({
      id: detailsViewId,
      title: translate("systemNotices"),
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
  }, [workbench, visible, hasNotices, translate]);
  return summary ? `${label}: ${summary.title}` : "";
};

const useSystemNotices = (workbench: WorkbenchCore) => {
  const { t: translate } = useWorkbenchTranslation();
  const notifications = useWorkbenchStore(workbench.notifications.store, (state) => state.notifications);
  const { pending, recovery, dismissProgress, dismissRecovery } = useOperationActivity(workbench);
  const notices = Object.values(notifications)
    .filter(isSystemNotice)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  const recoveryAlerts = recovery.filter((entry) => !entry.dismissed);
  const error = notices.find((notice) => notice.level === "error") ?? recoveryAlerts[0];
  const errorOnly = Boolean(error) && pending.length === 0 && notices.every((notice) => notice.level === "error");
  const normalLabel = notices.length ? translate("systemNotices") : translate("systemActivity");
  const summary = error ?? notices[0] ?? pending[0];
  return {
    notices,
    pending,
    recoveryAlerts,
    dismissProgress,
    dismissRecovery,
    summary,
    hasRecovery: recovery.length > 0,
    label: errorOnly ? translate("systemErrors") : normalLabel,
    error,
    errorOnly,
  };
};

const SystemNoticeIndicator = ({ workbench }: { workbench: WorkbenchCore }) => {
  const { summary, error } = useSystemNotices(workbench);
  if (summary && "showPending" in summary) return <OperationProgressIndicator title={summary.title} />;
  return (
    <HStack gap="xs" minW="0" color={error ? "fg.error" : undefined}>
      <Icon as={error ? TriangleAlert : Bell} boxSize="3.5" />
      <Text as="span" textStyle="label/XS/medium" maxW="2xs" truncate>
        {summary?.title}
      </Text>
    </HStack>
  );
};

const WorkbenchSystemNotices = ({ workbench }: { workbench: WorkbenchCore }) => {
  const { t: translate } = useWorkbenchTranslation();
  const { notices, pending, recoveryAlerts, dismissProgress, dismissRecovery, label, error, errorOnly } =
    useSystemNotices(workbench);
  const count = notices.length + recoveryAlerts.length + pending.length;
  if (!count) return null;
  return (
    <>
      <PopoverHeader
        icon={<Icon as={error ? TriangleAlert : Bell} />}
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
            <Button
              size="2xs"
              variant="ghost"
              onClick={() => {
                for (const notice of notices) workbench.notifications.dismiss(notice.id);
                for (const entry of pending) dismissProgress(entry.id);
                for (const entry of recoveryAlerts) dismissRecovery(entry.id);
              }}
            >
              {translate("dismissAll")}
            </Button>
          </>
        }
      />
      <ScrollArea
        minH="0"
        contentProps={{ paddingX: "sm", paddingBottom: "xs" }}
        viewportProps={{
          role: "region",
          "aria-label": translate(errorOnly ? "systemErrorList" : "systemNoticeList"),
          overscrollBehavior: "contain",
        }}
      >
        <Stack gap="sm" minW="0" data-popover-fit-content>
          {pending.map((entry) => (
            <HStack key={entry.id.description} justify="space-between">
              <OperationProgressIndicator title={entry.title} />
              <IconButton
                size="2xs"
                variant="ghost"
                aria-label={translate("dismissNamed", { name: entry.title })}
                onClick={() => dismissProgress(entry.id)}
              >
                <X />
              </IconButton>
            </HStack>
          ))}
          {recoveryAlerts.map((entry) => (
            <AlertMessage
              key={entry.id.description}
              status="error"
              title={entry.title}
              compact
              w="full"
              onClose={() => dismissRecovery(entry.id)}
              closeLabel={translate("dismissAlert", { name: entry.title })}
            >
              <Text>{recoveryMessage(entry)}</Text>
              {canReviewRecovery(entry) && (
                <Popover.Context>
                  {(popover) => (
                    <Button
                      size="2xs"
                      alignSelf="start"
                      onClick={() => {
                        popover.setOpen(false);
                        void runUserAction(workbench, "Review change", () =>
                          workbench.commands.executeCommand(recoverChangesCommandId, entry.id),
                        );
                      }}
                    >
                      {translate("reviewChange")}
                    </Button>
                  )}
                </Popover.Context>
              )}
            </AlertMessage>
          ))}
          {notices.map((notice) => (
            <AlertMessage
              key={notice.id}
              status={notice.level}
              title={notice.title}
              closeLabel={translate("dismissNamed", { name: notice.title })}
              onClose={() => workbench.notifications.dismiss(notice.id)}
              endElement={notice.actions?.map((action) => (
                <Button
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
                </Button>
              ))}
            >
              <Stack gap="xs" minW="0">
                <Text>{notice.message}</Text>
                <WorkbenchActionErrors workbench={workbench} target={`system-errors.${notice.id}`} anchored={false} />
              </Stack>
            </AlertMessage>
          ))}
        </Stack>
      </ScrollArea>
    </>
  );
};
