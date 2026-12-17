import { expect, test } from "bun:test";
import { $createParagraphNode, $createTextNode, $getRoot, createEditor, type ParagraphNode } from "lexical";
import { $createSkillNode, SkillNode } from "./skill-node";
import { $getTextContent, getTextFromSerializedEditorState } from "./utils";

test("a saved skill stays a single token and sends a readable agent instruction alongside the prompt", () => {
  const editor = createEditor({ nodes: [SkillNode] });
  editor.update(
    () => {
      $getRoot().append(
        $createParagraphNode().append($createSkillNode("create-ticket"), $createTextNode(" for #PS-1")),
      );
    },
    { discrete: true },
  );
  const saved = JSON.stringify(editor.getEditorState());
  const restored = editor.parseEditorState(saved);
  restored.read(() => {
    const paragraph = $getRoot().getFirstChildOrThrow<ParagraphNode>();
    expect(paragraph.getFirstDescendant()).toBeInstanceOf(SkillNode);
    expect($getTextContent($getRoot())).toBe("Use the create-ticket skill for #PS-1");
    expect(getTextFromSerializedEditorState(saved).trim()).toBe($getTextContent($getRoot()));
  });
});
