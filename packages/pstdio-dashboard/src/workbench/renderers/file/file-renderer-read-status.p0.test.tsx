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
