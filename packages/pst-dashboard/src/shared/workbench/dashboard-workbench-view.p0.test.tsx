import { expect, jest, test } from "bun:test";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { setDashboardExtensionsRegisteredProject } from "@/shared/extensions/extension-readiness";
import { createWorkbench } from "@/workbench/public/index";
import { useInitialCatalog } from "./dashboard-workbench-view";

const initialLayout = async (
  testLayout: (layout: { stage(): string; publish(): Promise<void>; deadline(): Promise<void> }) => Promise<void>,
) => {
  const workbench = createWorkbench();
  let view: ReactTestRenderer | undefined;
  let stage = "";
  const Observe = () => {
    stage = useInitialCatalog(workbench, true);
    return null;
  };
  jest.useFakeTimers();
  try {
    await act(async () => {
      view = create(<Observe />);
    });
    expect(stage).toBe("loading");
    await testLayout({
      stage: () => stage,
      publish: async () => {
        await act(async () => setDashboardExtensionsRegisteredProject(workbench, "project"));
      },
      deadline: async () => {
        await act(async () => {
          jest.advanceTimersByTime(100);
        });
      },
    });
  } finally {
    await act(async () => view?.unmount());
    jest.useRealTimers();
    workbench.dispose();
  }
};

test("a local catalog prioritizes the restored resource without waiting for the deadline", () =>
  initialLayout(async ({ stage, publish, deadline }) => {
    await publish();
    expect(stage()).toBe("resource");
    await deadline();
    expect(stage()).toBe("resource");
  }));

test("a stalled catalog releases navigation and a late reply cannot unmount it", () =>
  initialLayout(async ({ stage, publish, deadline }) => {
    await deadline();
    expect(stage()).toBe("shell");
    await publish();
    expect(stage()).toBe("shell");
  }));
