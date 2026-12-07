import { Dialog, Portal } from "@chakra-ui/react";
import { AlertMessage, SimpleCard, SimpleCardBody } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useRef, useSyncExternalStore } from "react";
import type { DesktopActivity, DesktopActivityItem, DesktopLifecycleBridge } from "@/lib/desktop-lifecycle-bridge";
import { BusyButton } from "../../shared/components/busy-button";
import { WorkbenchIcon } from "../../workbench/shell/shared/icon";
import { type DesktopQuitChoice, getDesktopQuitDecision } from "./desktop-quit-decision";

interface DesktopQuitConfirmationDialogProps {
  /** The work that quitting would cancel. The dialog is open while this is set. */
  activity: DesktopActivity | null;
  pending?: DesktopQuitChoice;
  error?: string;
  onCheck?: () => void;
  onKeepOpen: () => void;
  onQuit: () => void;
}

const activityGroups = (activity: DesktopActivity) => [
  { label: "Agent session", icon: "message-square", items: activity.sessions },
  { label: "Terminal", icon: "terminal", items: activity.terminals },
  { label: "Automation", icon: "workflow", items: activity.jobs },
];

const ActiveWorkCard = (props: { item: DesktopActivityItem; kind: string; icon: string }) => {
  const { item, kind, icon } = props;
  return (
    <SimpleCard as="li">
      <SimpleCardBody>
        <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)" }}>
          <WorkbenchIcon name={icon} size={16} color="fg.muted" />
          <div className="dashboard-stack" style={{ gap: "0", minWidth: 0, flex: "1" }}>
            <p
              title={item.label}
              className="dashboard-text-small"
              style={{ fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
            >
              {item.label}
            </p>
            <p
              title={item.description}
              className="dashboard-label-small"
              style={{
                fontWeight: 400,
                color: "var(--ui-muted-foreground)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {item.description ? `${kind} · ${item.description}` : kind}
            </p>
          </div>
        </div>
      </SimpleCardBody>
    </SimpleCard>
  );
};

export const DesktopQuitConfirmationDialog = (props: DesktopQuitConfirmationDialogProps) => {
  const { activity, pending, error, onCheck, onKeepOpen, onQuit } = props;
  const keepOpenRef = useRef<HTMLButtonElement>(null);

  return (
    <Dialog.Root
      role="alertdialog"
      open={activity !== null}
      scrollBehavior="inside"
      initialFocusEl={() => keepOpenRef.current}
      closeOnInteractOutside={false}
      closeOnEscape={!pending}
      onOpenChange={(details) => {
        if (!details.open) onKeepOpen();
      }}
    >
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>Active work is still running</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>
              <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
                {error && (
                  <AlertMessage
                    compact
                    status="error"
                    title="Desktop quit"
                    endElement={
                      onCheck && (
                        <SdkButton data-size="sm" onClick={onCheck}>
                          Check status
                        </SdkButton>
                      )
                    }
                  >
                    {error}
                  </AlertMessage>
                )}
                <Dialog.Description color="fg.muted" textStyle="paragraph/M/regular">
                  Quitting will stop these activities.
                </Dialog.Description>
                {activity && (
                  <ul
                    className="dashboard-stack"
                    style={{ gap: "var(--pstdio-space-md)", listStyle: "none", padding: 0, margin: 0 }}
                  >
                    {activityGroups(activity).flatMap((group) =>
                      group.items.map((item) => (
                        <ActiveWorkCard
                          key={`${group.label}:${item.id}`}
                          item={item}
                          kind={group.label}
                          icon={group.icon}
                        />
                      )),
                    )}
                  </ul>
                )}
              </div>
            </Dialog.Body>
            <Dialog.Footer flexWrap="wrap">
              <BusyButton
                ref={keepOpenRef}
                disabled={pending === "quit"}
                onClick={onKeepOpen}
                data-size="sm"
                busy={pending === "keep-open"}
                busyLabel="Keeping Prompt Studio open…"
              >
                Keep Prompt Studio open
              </BusyButton>
              <BusyButton
                disabled={pending === "keep-open"}
                onClick={onQuit}
                data-size="sm"
                data-variant="destructive"
                busy={pending === "quit"}
                busyLabel="Quitting…"
              >
                Cancel work and quit
              </BusyButton>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
};

/** Shows the desktop quit warning over the workbench while Electron waits for a choice. */
export const DesktopQuitConfirmation = (props: { bridge: DesktopLifecycleBridge }) => {
  const decision = getDesktopQuitDecision(props.bridge);
  const { activity, pending, error, canCheck } = useSyncExternalStore(decision.subscribe, decision.read, decision.read);
  return (
    <DesktopQuitConfirmationDialog
      activity={activity}
      pending={pending}
      error={error}
      onCheck={canCheck ? () => void decision.check() : undefined}
      onKeepOpen={() => void decision.choose("keep-open")}
      onQuit={() => void decision.choose("quit")}
    />
  );
};
