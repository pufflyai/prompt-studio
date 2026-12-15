import { expect, test } from "bun:test";
import { EnvironmentProvider } from "@chakra-ui/react";
import { ActionErrorSlot, AlertMessage, ChakraProvider, psTheme, ResourceActionMenu } from "@pstdio/ui";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench } from "../model";
import { ViewToolbarActions } from "./view-toolbar-actions";

test("settings show errors inline, clear them on menu retries, and lock open menus when edits start", async () => {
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
          actions={[{ id: "refresh", label: "Refresh", presentation: "secondary", run }]}
          settings={{ menuLabel: "Actions", disabled }}
        />
      </EnvironmentProvider>
    </ChakraProvider>
  );
  try {
    await act(async () => {
      tree = create(view());
    });
    const action = () => tree!.root.findByType(ResourceActionMenu).props.actions[0];
    await act(async () => {
      action().onClick();
    });
    expect(tree!.root.findByType(AlertMessage).props.title).toBe("Offline");
    expect(tree!.root.findAllByType(ActionErrorSlot)).toHaveLength(0);
    await act(async () => {
      action().onClick();
    });
    expect(tree!.root.findAllByType(AlertMessage)).toHaveLength(0);
    const queued = action().onClick;
    await act(async () => {
      tree!.update(view(true));
    });
    expect(action().isDisabled).toBe(true);
    await act(async () => {
      queued();
    });
    expect(calls).toBe(2);
  } finally {
    await act(async () => tree?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
