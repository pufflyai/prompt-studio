import { ScopedDialogContent, useUiPortalContainer, useUiScope } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Dialog, DialogBackdrop, DialogTitle } from "@ui-sdk/react/dialog";
import { useEffect, useSyncExternalStore } from "react";
import { BusyButton } from "../../../shared/components/busy-button";
import type { WorkbenchCore } from "../../model";
import { settingsLeaveGuard } from "./settings-leave-guard";

export const SettingsLeaveWarning = (props: { workbench: WorkbenchCore }) => {
  const container = useUiPortalContainer();
  const active = useUiScope()?.active ?? true;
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
    <Dialog
      container={container}
      open={active && warning !== null}
      closeOnOutsidePress={false}
      onOpenChange={(open, details) => {
        if (open) return;
        details.cancel();
        if (!warning?.saving) guard.stay();
      }}
    >
      <DialogBackdrop />
      <ScopedDialogContent className="workbench-overlay-content" data-size="sm" initialFocus="[data-stay]">
        <header className="workbench-dialog-header">
          <DialogTitle>Unsaved changes</DialogTitle>
        </header>
        <div className="workbench-dialog-body">
          <p>You have unsaved changes to “{warning?.title}”. Save before leaving?</p>
          {warning?.error ? (
            <p role="alert" style={{ color: "var(--pstdio-fg-error)" }}>
              {warning.error}
            </p>
          ) : null}
        </div>
        <footer className="workbench-dialog-footer">
          <SdkButton data-stay="" data-variant="ghost" disabled={warning?.saving} onClick={guard.stay}>
            Stay
          </SdkButton>
          <SdkButton data-variant="destructive" disabled={warning?.saving} onClick={() => void guard.leave(false)}>
            Discard changes
          </SdkButton>
          <BusyButton onClick={() => void guard.leave(true)} data-variant="solid" busy={warning?.saving}>
            Save and leave
          </BusyButton>
        </footer>
      </ScopedDialogContent>
    </Dialog>
  );
};
