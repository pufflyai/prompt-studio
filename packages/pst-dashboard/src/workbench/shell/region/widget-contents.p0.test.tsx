import { expect, test } from "bun:test";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench, type WorkbenchPanelRenderInput } from "../../model";
import { WorkbenchWidgetContents } from "./widget-contents";

const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
// A body without the page's own controls, which need a browser layout.
const instance = { instanceId: "app:one", panelId: "app", viewId: "owner", closable: false };

test("a webview left before its first render starts when the person returns to it", async () => {
  const frames: FrameRequestCallback[] = [];
  const paint = async () => {
    for (let frame = 0; frame < 2; frame++)
      await act(async () => {
        for (const run of frames.splice(0)) run(0);
      });
  };
  const previous = [environment.requestAnimationFrame, environment.cancelAnimationFrame] as const;
  const wasAct = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.requestAnimationFrame = (run) => frames.push(run);
  environment.cancelAnimationFrame = () => {};
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const workbench = createWorkbench();
  let started = 0;
  const contents = (visible: boolean) => (
    <WorkbenchWidgetContents
      webview
      defer
      renderer={{
        id: "app",
        render: () => {
          started++;
          return "App";
        },
      }}
      input={
        {
          workbench,
          panel: { id: "app", title: "App", region: "main", rendererId: "app" },
          instance,
          visible,
          refresh() {},
        } satisfies WorkbenchPanelRenderInput
      }
    />
  );
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(contents(true));
    });
    await act(async () => renderer!.update(contents(false)));
    await paint();
    expect(started).toBe(0);
    await act(async () => renderer!.update(contents(true)));
    expect(started).toBeGreaterThan(0);
    // Leaving again keeps the running webview.
    await act(async () => renderer!.update(contents(false)));
    expect(renderer!.toJSON()).not.toBeNull();
  } finally {
    await act(async () => renderer?.unmount());
    await workbench.dispose();
    [environment.requestAnimationFrame, environment.cancelAnimationFrame] = previous;
    environment.IS_REACT_ACT_ENVIRONMENT = wasAct;
  }
});
