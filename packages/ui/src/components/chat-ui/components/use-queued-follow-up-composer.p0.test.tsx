import { expect, test } from "bun:test";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { QueuedFollowUp } from "./message-types";
import { resolveKeyboardQueueDropId } from "./queued-follow-up-drag";
import { useQueuedFollowUpComposer } from "./use-queued-follow-up-composer";

const first = { id: "slot-1", position: 1, prompt: "First", revision: "first-revision" };
const second = { id: "slot-2", position: 2, prompt: "Second", revision: "second-revision" };
const reordered = [
  { ...second, id: first.id, position: first.position },
  { ...first, id: second.id, position: second.position },
];

test("an unsaved edit follows the moved request and stays separate from the replacement", async () => {
  let composer!: ReturnType<typeof useQueuedFollowUpComposer>;
  let renderer!: ReactTestRenderer;
  function Editor({ items }: { items: QueuedFollowUp[] }) {
    composer = useQueuedFollowUpComposer({ queuedFollowUps: items, defaultValue: "" });
    return null;
  }
  await act(() => {
    renderer = create(<Editor items={[first, second]} />);
  });
  try {
    await act(() => composer.edit(first));
    await act(() => composer.change("Unsaved edit"));
    await act(() => renderer.update(<Editor items={reordered} />));
    expect(composer.editingItemId).toBe(second.id);
    expect(composer.inputValue).toBe("Unsaved edit");
    expect(composer.stale).toBe(false);
    expect(composer.dirtyItemIds).toEqual([second.id]);
    await act(() => composer.edit(reordered[0]));
    expect(composer.inputValue).toBe(second.prompt);
    await act(() => composer.edit(reordered[1]));
    expect(composer.inputValue).toBe("Unsaved edit");
  } finally {
    await act(() => renderer.unmount());
  }
});

test("a keyboard drop preserves the chosen edge when the target moves to a different slot", () => {
  const drop = { kind: "before", item: first } as const;
  expect(resolveKeyboardQueueDropId([first, second], drop)).toBe("slot-1:before");
  expect(resolveKeyboardQueueDropId(reordered, drop)).toBe("slot-2:before");
  expect(resolveKeyboardQueueDropId([reordered[0]], drop)).toBeUndefined();
});
