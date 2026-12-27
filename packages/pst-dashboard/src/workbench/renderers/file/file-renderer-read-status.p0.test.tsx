import { expect, test } from "bun:test";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench, type RegisteredFileRendererContribution } from "../../model";
import { useFileRendererAuthority } from "./use-file-renderer-authority";
import { useFileRendererBinding } from "./use-file-renderer-binding";

test("a successful retry clears the file read error while preserving the manual draft", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previousEnvironment = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const workbench = createWorkbench();
  let failed = false;
  const contribution: RegisteredFileRendererContribution = {
    id: "document",
    title: "Document",
    source: "extension",
    ownerId: "notes",
    priority: 0,
    save: () => {},
    load: () => {
      if (failed) throw new Error("The document could not be loaded.");
      return { fileName: "document.md", content: "Published version" };
    },
  };
  let binding: ReturnType<typeof useFileRendererBinding>;
  const Capture = () => {
    const authority = useFileRendererAuthority(workbench);
    binding = useFileRendererBinding({
      workbench,
      contribution,
      loadKey: "document",
      cacheKey: "document",
      manualSave: true,
      authority,
    });
    return null;
  };
  let tree: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      tree = create(<Capture />);
    });
    await act(async () => binding.controllerRef.current!.handleChange("Unsaved draft"));
    failed = true;
    await act(async () => binding.retryReadRef.current!());
    expect(binding!.error?.message).toBe("The document could not be loaded.");
    failed = false;
    await act(async () => binding.retryReadRef.current!());
    expect(binding!.error).toBeNull();
    expect(binding!.controllerRef.current!.getDraft()).toBe("Unsaved draft");
    expect(binding!.editState.dirty).toBe(true);
  } finally {
    await act(async () => tree?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previousEnvironment;
  }
});

test("a read that started before a save does not bring the older text back", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previousEnvironment = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const workbench = createWorkbench();
  let stored = "Text";
  let reads = 0;
  let slow: ReturnType<typeof Promise.withResolvers<void>> | undefined;
  const contribution: RegisteredFileRendererContribution = {
    id: "note",
    title: "Note",
    source: "extension",
    ownerId: "notes",
    priority: 0,
    save: (_resource, content) => {
      stored = content;
    },
    async load() {
      reads++;
      const content = stored;
      await slow?.promise;
      return { fileName: "note.md", content };
    },
  };
  let binding: ReturnType<typeof useFileRendererBinding>;
  const Capture = () => {
    const authority = useFileRendererAuthority(workbench);
    binding = useFileRendererBinding({
      workbench,
      contribution,
      loadKey: "note",
      cacheKey: "note",
      manualSave: true,
      authority,
    });
    return null;
  };
  const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
  let tree: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      tree = create(<Capture />);
    });
    await settle();
    const release = Promise.withResolvers<void>();
    slow = release;
    await act(async () => binding.controllerRef.current!.handleRefreshEvent());
    await settle();
    expect(reads).toBe(2);
    await act(async () => {
      binding.controllerRef.current!.handleChange("Text and more");
      binding.controllerRef.current!.flush();
    });
    await settle();
    expect(stored).toBe("Text and more");
    slow = undefined;
    release.resolve();
    await settle();
    expect(reads).toBe(3);
    expect(binding!.controllerRef.current!.getDraft()).toBe("Text and more");
    expect(binding!.loaded).toMatchObject({ content: "Text and more", editorRevision: 1 });
  } finally {
    await act(async () => tree?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previousEnvironment;
  }
});
