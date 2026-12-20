import { expect, test } from "bun:test";
import { $createParagraphNode, $createTextNode, $getRoot, createEditor, type ParagraphNode } from "lexical";
import { createSerializedPromptState, skillOffsets } from "../../chat-ui/utils/editor-state";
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

test("restoring plain draft text preserves only the chosen skill after a repeated literal", () => {
  const editor = createEditor({ nodes: [SkillNode] });
  const first = "Use the demo skill";
  editor.update(
    () => {
      $getRoot().append(
        $createParagraphNode().append($createTextNode(first)),
        $createParagraphNode().append($createSkillNode("demo"), $createTextNode(" later")),
      );
    },
    { discrete: true },
  );
  const offsets = skillOffsets(JSON.stringify(editor.getEditorState()));
  const saved = createSerializedPromptState(`${first}\n${first} later`, offsets);
  editor.parseEditorState(saved).read(() => {
    expect($getRoot().getFirstChildOrThrow<ParagraphNode>().getFirstDescendant()).not.toBeInstanceOf(SkillNode);
    expect($getRoot().getLastChildOrThrow<ParagraphNode>().getFirstDescendant()).toBeInstanceOf(SkillNode);
  });
});
