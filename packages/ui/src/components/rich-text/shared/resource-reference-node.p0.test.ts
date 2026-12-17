import { expect, test } from "bun:test";
import { $createParagraphNode, $createTextNode, $getRoot, createEditor, type ParagraphNode } from "lexical";
import { $createSkillNode, SkillNode } from "../prompt-input/skill-node";
import { $getTextContent, getTextFromSerializedEditorState } from "../prompt-input/utils";
import { createMarkdownSourceDocument } from "./markdown-source-document";
import { $markdownBadges, $restoreMarkdownReferences, $restoreReferences } from "./reference-badges";
import { $createResourceReferenceNode, ResourceReferenceNode } from "./resource-reference-node";
import { createHeadlessEditor } from "./transformers/markdown-transformers-test-utils";

test("picked resource badges survive chat serialization alongside a skill and send the original aliases", () => {
  const editor = createEditor({ nodes: [SkillNode, ResourceReferenceNode] });
  const first = "Use the verify skill for #PS-1";
  const text = `${first}\n#PS-1 and #green-fox`;
  editor.update(
    () => {
      $getRoot().append(
        $createParagraphNode().append($createSkillNode("verify"), $createTextNode(" for #PS-1")),
        $createParagraphNode().append($createTextNode("#PS-1 and #green-fox")),
      );
      $restoreReferences((input) => {
        expect(input).toBe(text);
        return [
          { offset: input.lastIndexOf("#PS-1"), text: "#PS-1", icon: "ticket" },
          { offset: input.indexOf("#green-fox"), text: "#green-fox", icon: "messages-square" },
        ];
      });
    },
    { discrete: true },
  );
  const saved = JSON.stringify(editor.getEditorState());
  expect(getTextFromSerializedEditorState(saved).trim()).toBe(text);
  editor.parseEditorState(saved).read(() => {
    const root = $getRoot();
    expect($getTextContent(root)).toBe(text);
    expect(
      root
        .getFirstChildOrThrow<ParagraphNode>()
        .getChildren()
        .map((node) => node.getType()),
    ).toEqual(["skill", "text"]);
    expect(
      root
        .getLastChildOrThrow<ParagraphNode>()
        .getChildren()
        .map((node) => node.getType()),
    ).toEqual(["resource-reference", "text", "resource-reference"]);
  });
});

test("Activity exports a selected badge as its shorthand with the surrounding Markdown intact", () => {
  const editor = createHeadlessEditor();
  const source = createMarkdownSourceDocument("**Check** this");
  editor.update(
    () => {
      source.importToLexical();
      const paragraph = $getRoot().getFirstChildOrThrow<ParagraphNode>();
      paragraph.append(
        $createTextNode(" "),
        $createResourceReferenceNode({ text: "#PS-123", label: "Restore keyboard focus", icon: "ticket" }),
        $createTextNode(" now"),
      );
    },
    { discrete: true },
  );
  expect(editor.getEditorState().read(() => source.exportFromLexical($getRoot()))).toBe("**Check** this #PS-123 now");
});

test.each([
  "\\#PS-123 and #PS-123",
  "**Check** #PS-123 now",
  "Compare #PS-123\\_A1 now",
  "First\n\n#PS-123",
])("reopening an Activity reply keeps the exact badge and target in %s", (text) => {
  const editor = createHeadlessEditor();
  const source = createMarkdownSourceDocument(text);
  const badge = {
    offset: text.indexOf("#"),
    text: text.includes("_A1") ? "#PS-123_A1" : "#PS-123",
    target: "selected",
  };
  editor.update(
    () => {
      source.importToLexical();
      $restoreMarkdownReferences(() => [badge], text);
    },
    { discrete: true },
  );
  editor.read(() => {
    const exported = source.exportFromLexical($getRoot());
    expect(exported).toBe(text);
    expect($markdownBadges(exported)).toMatchObject([badge]);
  });
});
