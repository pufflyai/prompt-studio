import { expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import type { WebviewPaintSnapshot } from "pstdio-extensions/bridge/contract";
import type { ExtensionFrameProps } from "pstdio-extensions/bridge/host";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { getRuntimePaintCache } from "./runtime-paint-cache";
import { usePaintSnapshot } from "./use-paint-snapshot";

test("a retained view keeps each project's snapshot across project switches", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = {
    indexedDB: globalThis.indexedDB,
    observer: globalThis.ResizeObserver,
    act: environment.IS_REACT_ACT_ENVIRONMENT,
  };
  globalThis.indexedDB = new IDBFactory();
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver = class {
    constructor(private callback: ResizeObserverCallback) {}
    observe(target: Element) {
      this.callback([{ target, contentRect: { width: 800, height: 600 } } as ResizeObserverEntry], this as never);
    }
    disconnect() {}
    unobserve() {}
  };
  const owner = getRuntimeCollections();
  const cache = getRuntimePaintCache(owner);
  let paint!: ReturnType<typeof usePaintSnapshot>;
  const view = { id: "shared-view", webview: { moduleUrl: "/same-revision/module.js" } } as ExtensionFrameProps["view"];
  const Probe = ({ projectId, visible = true }: { projectId: string; visible?: boolean }) => {
    paint = usePaintSnapshot({ view, props: { projectId }, theme: "light", visible });
    return <div ref={paint.container} />;
  };
  const snapshot = (text: string): WebviewPaintSnapshot => ({
    generation: "capture",
    width: 800,
    height: 600,
    fresh: true,
    useful: true,
    rects: [
      {
        x: 0,
        y: 0,
        width: 300,
        height: 30,
        text,
        color: "rgb(0, 0, 0)",
        background: "rgb(255, 255, 255)",
        fontSize: 14,
        fontWeight: 400,
      },
    ],
  });
  let renderer: ReactTestRenderer | undefined;
  try {
    await cache.ready;
    await act(async () => {
      renderer = create(<Probe projectId="project-a" />, { createNodeMock: () => ({}) });
    });
    await act(async () => {
      paint.paint(snapshot("Project A text"));
    });
    await cache.flush();
    await act(async () => {
      renderer!.update(<Probe projectId="project-b" />);
    });
    await act(async () => {
      paint.paint(snapshot("Project B text"));
    });
    await cache.flush();
    await act(async () => {
      renderer!.update(<Probe projectId="project-a" />);
      paint.restart();
    });
    expect(paint.html).toContain("Project A text");
    expect(paint.html).not.toContain("Project B text");
    await act(async () => {
      renderer!.update(<Probe projectId="project-b" />);
      paint.restart();
    });
    expect(paint.html).toContain("Project B text");
    await act(async () => renderer!.update(<Probe projectId="project-b" visible={false} />));
    expect(paint.html).toBeNull();
    await act(async () => renderer!.update(<Probe projectId="project-b" />));
    expect(paint.html).toContain("Project B text");
  } finally {
    await act(async () => renderer?.unmount());
    await owner.dispose();
    globalThis.indexedDB = previous.indexedDB;
    globalThis.ResizeObserver = previous.observer;
    environment.IS_REACT_ACT_ENVIRONMENT = previous.act;
  }
});
