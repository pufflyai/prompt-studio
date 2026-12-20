import { Button, Text } from "@chakra-ui/react";
import { ScopedDialog as Dialog, Portal } from "@pstdio/ui";
import { useEffect, useSyncExternalStore } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore } from "../../model";
import { settingsLeaveGuard } from "./settings-leave-guard";

export const SettingsLeaveWarning = (props: { workbench: WorkbenchCore }) => {
  const { t: translate } = useWorkbenchTranslation();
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
              <Dialog.Title>{translate("unsavedChanges")}</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>
              <Text>{translate("saveBeforeLeaving", { title: warning?.title ?? "" })}</Text>
              {warning?.error ? (
                <Text role="alert" color="fg.error">
                  {warning.error}
                </Text>
              ) : null}
            </Dialog.Body>
            <Dialog.Footer flexWrap="wrap">
              <Button variant="ghost" disabled={warning?.saving} onClick={guard.stay}>
                {translate("stay")}
              </Button>
              <Button variant="destructive" disabled={warning?.saving} onClick={() => void guard.leave(false)}>
                {translate("discardChanges")}
              </Button>
              <Button variant="primary" loading={warning?.saving} onClick={() => void guard.leave(true)}>
                {translate("saveAndLeave")}
              </Button>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
};
