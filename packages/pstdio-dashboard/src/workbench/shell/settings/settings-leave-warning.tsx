import { ScopedDialog as Dialog, Portal } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useEffect, useSyncExternalStore } from "react";
import { BusyButton } from "../../../shared/components/busy-button";
import type { WorkbenchCore } from "../../model";
import { settingsLeaveGuard } from "./settings-leave-guard";

export const SettingsLeaveWarning = (props: { workbench: WorkbenchCore }) => {
  const guard = settingsLeaveGuard(props.workbench);
  const warning = useSyncExternalStore(guard.subscribe, guard.getSnapshot);
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (guard.isDirty()) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [guard]);
  return (
    <Dialog.Root
      open={warning !== null}
      size="sm"
      closeOnInteractOutside={false}
      onOpenChange={(details) => {
        if (!details.open) guard.stay();
      }}
    >
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>Unsaved changes</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>
              <p>You have unsaved changes to “{warning?.title}”. Save before leaving?</p>
              {warning?.error ? (
                <p role="alert" style={{ color: "var(--pstdio-fg-error)" }}>
                  {warning.error}
                </p>
              ) : null}
            </Dialog.Body>
            <Dialog.Footer flexWrap="wrap">
              <SdkButton data-variant="ghost" disabled={warning?.saving} onClick={guard.stay}>
                Stay
              </SdkButton>
              <SdkButton data-variant="destructive" disabled={warning?.saving} onClick={() => void guard.leave(false)}>
                Discard changes
              </SdkButton>
              <BusyButton onClick={() => void guard.leave(true)} data-variant="solid" busy={warning?.saving}>
                Save and leave
              </BusyButton>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
};
