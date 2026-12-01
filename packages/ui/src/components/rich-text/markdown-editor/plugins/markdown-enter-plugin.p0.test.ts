import { expect, test } from "bun:test";
import { registerList } from "@lexical/list";
import {
  $getRoot,
  $getSelection,
  $isRangeSelection,
  INSERT_LINE_BREAK_COMMAND,
  INSERT_PARAGRAPH_COMMAND,
  type LexicalCommand,
} from "lexical";
import { exportLexicalToMarkdown, importMarkdownToLexical } from "../../shared/markdown-codec";
import { createHeadlessEditor } from "../../shared/transformers/markdown-transformers-test-utils";
import { registerMarkdownSubmit } from "./markdown-enter-plugin";

const press = (markdown: string, commands: LexicalCommand<boolean | undefined>[], typed = "") => {
  const editor = createHeadlessEditor();
  let submitted = 0;
  registerList(editor);
  registerMarkdownSubmit(editor, () => {
    submitted += 1;
  });
  editor.update(
    () => {
      importMarkdownToLexical(markdown);
      $getRoot().selectEnd();
    },
    { discrete: true },
  );
  for (const command of commands) editor.update(() => editor.dispatchCommand(command, false), { discrete: true });
  editor.update(
    () => {
      const selection = $getSelection();
      if (typed && $isRangeSelection(selection)) selection.insertText(typed);
    },
    { discrete: true },
  );
  let result = "";
  editor.read(() => {
    result = exportLexicalToMarkdown($getRoot()).trim();
  });
  return { markdown: result, submitted };
};

test("Enter submits without changing the comment", () => {
  expect(press("Looks good", [INSERT_PARAGRAPH_COMMAND])).toEqual({ markdown: "Looks good", submitted: 1 });
});

test("Shift+Enter starts a new paragraph instead of submitting", () => {
  expect(press("First", [INSERT_LINE_BREAK_COMMAND], "Second")).toEqual({
    markdown: "First\n\nSecond",
    submitted: 0,
  });
});

test("Shift+Enter continues a list, and on an empty item leaves it", () => {
  expect(press("- First", [INSERT_LINE_BREAK_COMMAND], "Second").markdown).toBe("- First\n- Second");
  expect(press("- First", [INSERT_LINE_BREAK_COMMAND, INSERT_LINE_BREAK_COMMAND], "After").markdown).toBe(
    "- First\n\nAfter",
  );
});
