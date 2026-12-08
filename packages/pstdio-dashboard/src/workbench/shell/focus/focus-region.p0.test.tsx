import { expect, test } from "bun:test";
import { Activity, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench } from "../../model";
import { batchWorkbenchChanges } from "../../model/shared/store/workbench-batch";
import { createWorkbenchStore } from "../../model/shared/store/workbench-store";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { WorkbenchFocusRegion } from "./focus-region";

const fixture = async () => {
  const globals = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previousAct = globals.IS_REACT_ACT_ENVIRONMENT;
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  globals.IS_REACT_ACT_ENVIRONMENT = true;
  const workbench = createWorkbench();
  const content = createWorkbenchStore({ initialState: { opened: false } });
  const events: string[] = [];
  const outside = {};
  const child = {};
  const fontStyle = { textContent: "" };
  const document = {
    activeElement: outside,
    querySelector: (selector: string) => (selector.startsWith("style[") ? fontStyle : null),
  };
  Object.defineProperty(globalThis, "document", { configurable: true, value: document });
  let committed = false;
  const node = (region: "main" | "side") => {
    const element = {
      closest: () => element,
      contains: (target: unknown) => target === element || (region === "main" && target === child),
      focus: () => {
        events.push(`${region}:${committed ? "new" : "old"}`);
        document.activeElement = element;
        workbench.focus.setActiveRegion(region);
      },
    };
    return element;
  };
  const main = node("main");
  const side = node("side");
  const Content = () => {
    const opened = useWorkbenchStore(content, (state) => state.opened);
    useLayoutEffect(() => {
      if (opened) {
        committed = true;
        events.push("commit:new");
      }
    }, [opened]);
    return <span>{opened ? "New document" : "Previous document"}</span>;
  };
  const Regions = ({ hidden }: { hidden: boolean }) => {
    const active = useWorkbenchStore(workbench.activation.store, (state) => state.active);
    return (
      <Activity mode={hidden || !active ? "hidden" : "visible"}>
        <WorkbenchFocusRegion workbench={workbench} region="main">
          <Content />
        </WorkbenchFocusRegion>
        <WorkbenchFocusRegion workbench={workbench} region="side">
          {null}
        </WorkbenchFocusRegion>
      </Activity>
    );
  };
  const view = (hidden = false) => (
    <WorkbenchThemeProvider>
      <Regions hidden={hidden} />
    </WorkbenchThemeProvider>
  );
  let tree: ReactTestRenderer | undefined;
  await act(async () => {
    tree = create(view());
  });
  // Emotion's server renderer omits host refs. Supply the same nodes that a DOM renderer attaches.
  for (const [region, element] of [
    ["main", main],
    ["side", side],
  ] as const) {
    const mounted = tree!.root.findAllByProps({ "data-workbench-focus-region": region });
    const reference = mounted.map((node) => node.props.ref).find((ref) => ref && "current" in ref);
    if (!reference) throw new Error(`Missing ${region} host ref`);
    reference.current = element;
  }
  return {
    workbench,
    content,
    document,
    events,
    outside,
    child,
    main,
    update: async (hidden: boolean) => act(async () => tree!.update(view(hidden))),
    unmount: async () => act(async () => tree?.unmount()),
    async close() {
      await act(async () => tree?.unmount());
      await workbench.dispose();
      content.dispose();
      if (previousDocument) Object.defineProperty(globalThis, "document", previousDocument);
      else Reflect.deleteProperty(globalThis, "document");
      globals.IS_REACT_ACT_ENVIRONMENT = previousAct;
    },
  };
};

test("a region receives requested focus before the new document commits", async () => {
  const f = await fixture();
  try {
    await act(async () => {
      batchWorkbenchChanges(() => {
        f.content.setState({ opened: true });
        f.workbench.focus.setActiveRegion("main");
      });
    });
    expect(f.events).toEqual(["main:old", "commit:new"]);
    expect(f.document.activeElement).toBe(f.main);
  } finally {
    await f.close();
  }
});

test("a late focus listener can redirect a region request without blurring its focused child", async () => {
  const f = await fixture();
  f.document.activeElement = f.child;
  await act(async () => f.workbench.focus.setActiveRegion("main"));
  const redirect = f.workbench.focus.onDidChange((region) => {
    if (region === "side") f.workbench.focus.setActiveRegion("main");
  });
  try {
    await act(async () => f.workbench.focus.setActiveRegion("side"));
    expect(f.document.activeElement).toBe(f.child);
    expect(f.events).toEqual([]);
  } finally {
    redirect.dispose();
    await f.close();
  }
});

test("a notification queued by a later focus listener preserves the final region's focused child", async () => {
  const f = await fixture();
  const redirectStore = createWorkbenchStore({ initialState: { redirect: false } });
  f.document.activeElement = f.child;
  await act(async () => f.workbench.focus.setActiveRegion("main"));
  const stop = redirectStore.subscribe((state) => {
    if (state.redirect) f.workbench.focus.setActiveRegion("main");
  });
  const redirect = f.workbench.focus.onDidChange((region) => {
    if (region === "side") redirectStore.setState({ redirect: true });
  });
  try {
    await act(async () => f.workbench.focus.setActiveRegion("side"));
    expect(f.document.activeElement).toBe(f.child);
    expect(f.events).toEqual([]);
  } finally {
    redirect.dispose();
    stop();
    redirectStore.dispose();
    await f.close();
  }
});

test("keyboard mode keeps its focus and the passive fallback restores the region afterward", async () => {
  const f = await fixture();
  try {
    await act(async () => {
      f.workbench.keyboard.open();
      f.workbench.focus.setActiveRegion("main");
    });
    expect(f.document.activeElement).toBe(f.outside);
    await act(async () => f.workbench.keyboard.close(false));
    expect(f.document.activeElement).toBe(f.main);
  } finally {
    await f.close();
  }
});

test("hidden and unmounted regions release focus observation while remount retains its fallback", async () => {
  const f = await fixture();
  try {
    await f.update(true);
    await act(async () => f.workbench.focus.setActiveRegion("main"));
    expect(f.document.activeElement).toBe(f.outside);
    await f.update(false);
    expect(f.document.activeElement).toBe(f.main);
    await f.unmount();
    f.document.activeElement = f.outside;
    f.workbench.focus.setActiveRegion("side");
    f.workbench.focus.setActiveRegion("main");
    expect(f.document.activeElement).toBe(f.outside);
  } finally {
    await f.close();
  }
});

test("a workbench deactivated in the focus batch preserves the outside focus", async () => {
  const f = await fixture();
  try {
    await act(async () => {
      batchWorkbenchChanges(() => {
        f.workbench.focus.setActiveRegion("main");
        f.workbench.activation.setActive(false);
      });
    });
    expect(f.document.activeElement).toBe(f.outside);
    expect(f.events).toEqual([]);
  } finally {
    await f.close();
  }
});
