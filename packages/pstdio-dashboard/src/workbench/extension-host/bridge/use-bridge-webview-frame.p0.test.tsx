import { expect, test } from "bun:test";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench } from "../../model";
import { useBridgeWebviewFrame } from "./use-bridge-webview-frame";

const editor = "placement.setUnsavedChanges";

const setup = () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { configurable: true, value: true });
  const workbench = createWorkbench();
  let current: ReturnType<typeof useBridgeWebviewFrame>;
  let tree: ReactTestRenderer;
  const Probe = ({ id, declaration }: { id: string; declaration: string }) => {
    current = useBridgeWebviewFrame({
      workbench,
      resource: { type: "document", id },
      observeAfterReady: true,
      view: {
        extensionId: "example.notes",
        id: "editor",
        label: "Editor",
        webview: { moduleUrl: "editor.js", runtimeUrl: "runtime.html", styles: [], capabilities: [declaration] },
      },
    });
    return null;
  };
  return {
    async render(id: string, declaration = editor) {
      await act(async () => {
        const node = <Probe id={id} declaration={declaration} />;
        if (tree) tree.update(node);
        else tree = create(node);
      });
      return current;
    },
    async dispose() {
      await act(async () => tree.unmount());
      workbench.dispose();
      if (previous) Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", previous);
      else Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
    },
  };
};

test("bare and versioned declarations isolate the same editor documents", async () => {
  const fixture = setup();
  try {
    const first = await fixture.render("a");
    expect(first.editorKey).toBeDefined();
    expect((await fixture.render("a", `${editor}@1`)).editorKey).toBe(first.editorKey);
    const second = await fixture.render("b", `${editor}@1`);
    expect(second.editorKey).not.toBe(first.editorKey);
    expect((await fixture.render("b")).editorKey).toBe(second.editorKey);
    expect((await fixture.render("b", `${editor}@99`)).editorKey).toBeUndefined();
    expect((await fixture.render("b", `${editor}:other`)).editorKey).toBeUndefined();
    expect((await fixture.render("b", "placement.close")).editorKey).toBeUndefined();
  } finally {
    await fixture.dispose();
  }
});

test("a replacement editor starts loading without its predecessor's readiness or error", async () => {
  const fixture = setup();
  try {
    const first = await fixture.render("a");
    await act(async () => first.frame.onReady());
    expect((await fixture.render("a")).ready).toBe(true);
    const second = await fixture.render("b");
    expect(second.ready).toBe(false);
    await act(async () => second.frame.onError(new Error("Cannot load B")));
    expect((await fixture.render("b")).error).toBe("Cannot load B");
    const reopened = await fixture.render("a");
    expect(reopened.error).toBeNull();
    expect(reopened.ready).toBe(false);
    await act(async () => first.frame.onReady());
    expect((await fixture.render("a")).ready).toBe(false);
    await act(async () => reopened.frame.onReady());
    await act(async () => second.frame.onError(new Error("Late B error")));
    expect(await fixture.render("a")).toMatchObject({ ready: true, error: null });
  } finally {
    await fixture.dispose();
  }
});
