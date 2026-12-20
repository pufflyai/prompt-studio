import { expect, test } from "bun:test";
import { registerRichText } from "@lexical/rich-text";
import { $getRoot, IS_APPLE, KEY_DOWN_COMMAND } from "lexical";
import { createMarkdownSourceDocument } from "../../markdown-source-document";
import { createHeadlessEditor } from "../../transformers/markdown-transformers-test-utils";
import { registerStrikethroughShortcut } from "./strikethrough-shortcut";

const press = (key: string, modifiers: { shiftKey?: boolean; primary?: boolean }) => {
  let prevented = false;
  const event = {
    key,
    code: `Key${key.toUpperCase()}`,
    shiftKey: modifiers.shiftKey ?? false,
    altKey: false,
    metaKey: Boolean(modifiers.primary && IS_APPLE),
    ctrlKey: Boolean(modifiers.primary && !IS_APPLE),
    preventDefault: () => {
      prevented = true;
    },
  } as unknown as KeyboardEvent;
  return { event, prevented: () => prevented };
};

test("the primary modifier with Shift+X toggles strikethrough on the selection and saves as ~~text~~", () => {
  const document = createMarkdownSourceDocument("Old plan");
  const editor = createHeadlessEditor();
  registerRichText(editor);
  registerStrikethroughShortcut(editor);
  editor.update(() => document.importToLexical(), { discrete: true });
  const toggle = () => {
    const key = press("X", { shiftKey: true, primary: true });
    editor.update(
      () => {
        $getRoot().select(0, $getRoot().getChildrenSize());
        editor.dispatchCommand(KEY_DOWN_COMMAND, key.event);
      },
      { discrete: true },
    );
    return key.prevented();
  };
  const markdown = () => editor.read(() => document.exportFromLexical($getRoot()));

  expect(toggle()).toBe(true);
  expect(markdown()).toBe("~~Old plan~~");
  toggle();
  expect(markdown()).toBe("Old plan");

  // Other chords, such as plain Shift+X or the primary modifier with X (cut), are left alone.
  for (const modifiers of [{ shiftKey: true }, { primary: true }]) {
    const key = press("x", modifiers);
    editor.update(() => editor.dispatchCommand(KEY_DOWN_COMMAND, key.event), { discrete: true });
    expect(key.prevented()).toBe(false);
  }
  expect(markdown()).toBe("Old plan");
});
