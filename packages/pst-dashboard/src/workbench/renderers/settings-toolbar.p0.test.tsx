import { expect, test } from "bun:test";
import { EnvironmentProvider } from "@chakra-ui/react";
import { ActionErrorSlot, AlertMessage, ChakraProvider, psTheme, ResourceActionMenu } from "@pstdio/ui";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench } from "../model";
import { settingsLeaveGuard } from "../shell/settings/settings-leave-guard";
import { ViewToolbarActions } from "./view-toolbar-actions";

test("settings run clipboard actions on selection, clear retry errors and lock open menus during edits", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const workbench = createWorkbench();
  let tree: ReactTestRenderer | undefined;
  let calls = 0;
  const run = () => {
    calls++;
    if (calls === 1) throw new Error("Offline");
  };
  const root = Object.assign(new EventTarget(), {
    nodeType: 9,
    defaultView: new EventTarget(),
    getElementById: () => null,
    body: { nodeType: 1 },
    getRootNode: () => root,
  }) as unknown as Document;
  const view = (disabled = false) => (
    <ChakraProvider value={psTheme}>
      <EnvironmentProvider value={root}>
        <ViewToolbarActions
          workbench={workbench}
          actions={[
            { id: "refresh", label: "Refresh", presentation: "secondary", run },
            { id: "copy", label: "Copy", presentation: "secondary", copyResultToClipboard: true, run },
            { id: "ambiguous", label: "A", presentation: "secondary", run },
            { id: "ambiguous", label: "B", presentation: "secondary", run },
          ]}
          settings={{ menuLabel: "Actions", disabled }}
        />
      </EnvironmentProvider>
    </ChakraProvider>
  );
  try {
    await act(async () => {
      tree = create(view());
    });
    const action = (index = 0) => tree!.root.findByType(ResourceActionMenu).props.actions[index];
    expect(action(2)).toBeUndefined();
    expect(action().onSelect).toBeUndefined();
    expect(action(1).onClick).toBeUndefined();

    await act(async () => {
      action().onClick();
    });
    expect(tree!.root.findByType(AlertMessage).props.title).toBe("Offline");
    expect(tree!.root.findAllByType(ActionErrorSlot)).toHaveLength(0);
    await act(async () => {
      action().onClick();
    });
    expect(tree!.root.findAllByType(AlertMessage)).toHaveLength(0);
    await act(async () => {
      action(1).onSelect();
      expect(calls).toBe(3);
    });
    let unregister: () => void = () => {};
    await act(async () => {
      unregister = settingsLeaveGuard(workbench).register({ title: "Parent", dirty: true, save() {}, reset() {} });
    });
    expect(action().isDisabled).toBe(true);
    await act(async () => unregister());
    expect(action().isDisabled).toBeFalsy();
    const queued = action().onClick;
    const copy = action(1).onSelect;
    await act(async () => {
      tree!.update(view(true));
    });
    expect(action().isDisabled).toBe(true);
    await act(async () => {
      queued();
      copy();
    });
    expect(calls).toBe(3);
  } finally {
    await act(async () => tree?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
