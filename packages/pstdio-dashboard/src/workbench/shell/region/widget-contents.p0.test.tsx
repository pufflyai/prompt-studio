import { expect, test } from "bun:test";
import { useEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench } from "../../model";
import { ViewActivityContext } from "../shared/view-activity-context";
import { WorkbenchWidgetContents } from "./widget-contents";

test("switching projects keeps a visited terminal connected without starting a hidden owner", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const workbench = createWorkbench();
  const events: string[] = [];
  const Terminal = () => {
    useEffect(() => {
      events.push("open");
      return () => {
        events.push("dispose");
      };
    }, []);
    return null;
  };
  const renderer = { id: "shell", render: () => <Terminal /> };
  const panel = (active: boolean, owner = renderer, placementOpen = true) => (
    <ViewActivityContext value={active}>
      <WorkbenchWidgetContents
        terminal
        defer={false}
        renderer={owner}
        input={{
          workbench,
          placementOpen,
          panel: { id: "shell", title: "Terminal", region: "main", rendererId: "shell" },
          instance: { instanceId: "terminal", panelId: "shell", closable: true },
          refresh() {},
        }}
      />
    </ViewActivityContext>
  );
  let root: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      root = create(panel(false));
    });
    expect(events).toEqual([]);
    await act(async () => root?.update(panel(true)));
    await act(async () => root?.update(panel(false)));
    await act(async () => root?.update(panel(true)));
    expect(events).toEqual(["open"]);
    const replacement = { ...renderer };
    await act(async () => root?.update(panel(false, replacement)));
    expect(events).toEqual(["open", "dispose"]);
    await act(async () => root?.update(panel(true, replacement)));
    await act(async () => root?.update(panel(false, replacement)));
    expect(events).toEqual(["open", "dispose", "open"]);
    await act(async () => root?.update(panel(false, replacement, false)));
    await act(async () => root?.update(panel(false, replacement)));
    expect(events).toEqual(["open", "dispose", "open", "dispose"]);
  } finally {
    await act(async () => root?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
