import { expect, test } from "bun:test";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createSerializedPromptState } from "../utils/editor-state";
import type { QueuedFollowUp } from "./message-types";
import { resolveKeyboardQueueDropId } from "./queued-follow-up-drag";
import { useQueuedFollowUpComposer } from "./use-queued-follow-up-composer";

const first = { id: "slot-1", position: 1, prompt: "First", revision: "first-revision" };
const second = { id: "slot-2", position: 2, prompt: "Second", revision: "second-revision" };
const reordered = [
  { ...second, id: first.id, position: first.position },
  { ...first, id: second.id, position: second.position },
];

const mountEditor = async (options: Partial<Parameters<typeof useQueuedFollowUpComposer>[0]> = {}) => {
  let composer!: ReturnType<typeof useQueuedFollowUpComposer>;
  let renderer!: ReactTestRenderer;
  function Editor({ items, unsavedEditKeys }: { items: QueuedFollowUp[]; unsavedEditKeys?: string[] }) {
    composer = useQueuedFollowUpComposer({ queuedFollowUps: items, defaultValue: "", unsavedEditKeys, ...options });
    return null;
  }
  await act(() => {
    renderer = create(<Editor items={[first, second]} />);
  });
  return {
    read: () => composer,
    update: (items: QueuedFollowUp[], unsavedEditKeys?: string[]) =>
      act(() => renderer.update(<Editor items={items} unsavedEditKeys={unsavedEditKeys} />)),
    close: () => act(() => renderer.unmount()),
  };
};

test("an unsaved edit follows the moved request and stays separate from the replacement", async () => {
  const editor = await mountEditor();
  const read = editor.read;
  try {
    await act(() => read().edit(first));
    await act(() => read().change("Unsaved edit"));
    const requestKey = read().itemKeys.get(first.id);
    await editor.update(reordered);
    expect(read().editingItemId).toBe(second.id);
    expect(read().itemKeys.get(second.id)).toBe(requestKey);
    expect(read().itemKeys.get(first.id)).not.toBe(requestKey);
    expect(read().inputValue).toBe("Unsaved edit");
    expect(read().stale).toBe(false);
    expect(read().dirtyItemIds).toEqual([second.id]);
    await act(() => read().edit(reordered[0]));
    expect(read().inputValue).toBe(second.prompt);
    await act(() => read().edit(reordered[1]));
    expect(read().inputValue).toBe("Unsaved edit");
  } finally {
    await editor.close();
  }
});

test("reselecting a stale saved request keeps its unsaved text and editor identity", async () => {
  const editor = await mountEditor();
  const read = editor.read;
  const changed = { ...first, prompt: "Saved elsewhere", revision: "changed-revision" };
  try {
    await act(() => read().edit(first));
    const key = read().editorKey;
    await act(() => read().change("Unsaved edit"));
    await editor.update([changed, second]);
    expect(read().stale).toBe(true);
    await act(() => read().selectDraft());
    await act(() => read().edit(changed));
    expect(read().stale).toBe(false);
    expect(read().editorKey).toBe(key);
    expect(read().inputValue).toBe("Unsaved edit");
  } finally {
    await editor.close();
  }
});

test("an edited request dispatched after moving can be created again", async () => {
  const editor = await mountEditor();
  const read = editor.read;
  try {
    await act(() => read().edit(first));
    await act(() => read().change("Unsaved edit"));
    await editor.update(reordered);
    expect(read().editingItemId).toBe(second.id);
    await editor.update([reordered[0]]);
    expect(read().createNew).toBe(true);
    expect(read().stale).toBe(false);
    expect(read().inputValue).toBe("Unsaved edit");
  } finally {
    await editor.close();
  }
});

test("rows with the same provider revision keep separate drafts", async () => {
  const editor = await mountEditor();
  const read = editor.read;
  const sharedRevision = { ...second, revision: first.revision };
  try {
    await editor.update([first, sharedRevision]);
    await act(() => read().edit(first));
    await act(() => read().change("Unsaved edit"));
    await act(() => read().edit(sharedRevision));
    expect(read().editingItemId).toBe(second.id);
    expect(read().inputValue).toBe(second.prompt);
  } finally {
    await editor.close();
  }
});

test("a coalesced reorder and removal cannot attach the removed request edit to the surviving row", async () => {
  const editor = await mountEditor();
  const read = editor.read;
  const third = { id: "slot-3", position: 3, prompt: "Third", revision: "third-revision" };
  const survivor = { ...first, prompt: "Second\n\nFirst", revision: "combined-revision" };
  try {
    await editor.update([first, second, third]);
    await act(() => read().edit(first));
    await act(() => read().change("Unsaved edit"));
    await editor.update([survivor, third]);
    expect(read().createNew).toBe(true);
    expect(read().editingItemId).toBeNull();
    expect(read().inputValue).toBe("Unsaved edit");
    const retainedKey = read().editorKey;
    await act(() => read().selectDraft());
    await act(() => read().edit(survivor));
    expect(read().inputValue).toBe(survivor.prompt);
    expect(read().retainedEdits).toEqual([{ key: retainedKey, text: "Unsaved edit" }]);
    await act(() => read().resumeEdit(retainedKey));
    expect(read().inputValue).toBe("Unsaved edit");
    expect(read().createNew).toBe(true);
    await act(() => read().discard());
    expect(read().retainedEdits).toEqual([]);
  } finally {
    await editor.close();
  }
});

test("an unsaved edit remains available when its row disappears after switching editors", async () => {
  const editor = await mountEditor();
  const read = editor.read;
  try {
    await act(() => read().edit(first));
    await act(() => read().change("Unsaved edit"));
    const key = read().editorKey;
    await act(() => read().edit(second));
    await editor.update([second]);
    expect(read().inputValue).toBe(second.prompt);
    expect(read().retainedEdits).toEqual([{ key, text: "Unsaved edit" }]);
    await act(() => read().resumeEdit(key));
    expect(read().inputValue).toBe("Unsaved edit");
    expect(read().createNew).toBe(true);
  } finally {
    await editor.close();
  }
});

test("settings and attachment edits survive a row disappearing after switching editors", async () => {
  const editor = await mountEditor();
  const read = editor.read;
  try {
    await act(() => read().edit(first));
    const key = read().editorKey;
    await editor.update([first, second], [key]);
    await act(() => read().edit(second));
    await editor.update([second], [key]);
    expect(read().retainedEdits).toEqual([{ key, text: first.prompt }]);
    await act(() => read().resumeEdit(key));
    expect(read().editorKey).toBe(key);
    expect(read().createNew).toBe(true);
  } finally {
    await editor.close();
  }
});

test("a completed attachment can restore an editor after the request leaves the queue", async () => {
  const editor = await mountEditor();
  const read = editor.read;
  try {
    await act(() => read().edit(first));
    const key = read().editorKey;
    await act(() => read().edit(second));
    await editor.update([second]);
    expect(read().retainedEdits).toEqual([]);
    await editor.update([second], [key]);
    expect(read().retainedEdits).toEqual([{ key, text: first.prompt }]);
    await act(() => read().resumeEdit(key));
    expect(read().editorKey).toBe(key);
  } finally {
    await editor.close();
  }
});

test("a keyboard drop preserves the chosen edge when the target moves to a different slot", () => {
  const drop = { kind: "before", item: first } as const;
  expect(resolveKeyboardQueueDropId([first, second], drop)).toBe("slot-1:before");
  expect(resolveKeyboardQueueDropId(reordered, drop)).toBe("slot-2:before");
  expect(resolveKeyboardQueueDropId([reordered[0]], drop)).toBeUndefined();
});

test("recovering an edit saves the selected skills before persisting the draft", async () => {
  const text = "Use the demo skill today";
  let draft = "";
  let offsets: number[] = [];
  let saved: number[] = [];
  const editor = await mountEditor({
    canRestoreDraft: true,
    draftSource: {
      getSnapshot: () => draft,
      subscribe: () => () => {},
      setSkillOffsets: (_, positions) => {
        offsets = positions;
      },
    },
    onChange: (value) => {
      draft = value;
      saved = offsets;
    },
  });
  try {
    await act(() => editor.read().edit(first));
    await act(() => editor.read().changeState(text, createSerializedPromptState(text, [0])));
    expect(offsets).toEqual([]);
    await editor.update([]);
    expect(draft).toBe(text);
    expect(saved).toEqual([0]);
  } finally {
    await editor.close();
  }
});
