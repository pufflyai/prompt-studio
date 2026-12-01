import { $createCodeNode } from "@lexical/code";
import { $createParagraphNode, $isParagraphNode, type TextNode } from "lexical";
import { createEmptyMarkdownTable } from "../../shared/markdown-table";
import { $createDataTableNode } from "../../shared/nodes/DataTableNode";
import { $createHRNode } from "../../shared/plugins/HorizontalRulePlugin/HorizontalRuleNode";

export type SlashBlockId = "table" | "code" | "divider";

const createTableId = () => {
  const unique = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
  return `table-${unique}`;
};

// Each block uses a node the shared editor config registers, so it also round-trips through Markdown.
const $createSlashBlock = (id: SlashBlockId) => {
  if (id === "table") return $createDataTableNode(createEmptyMarkdownTable(createTableId()));
  if (id === "code") return $createCodeNode();
  return $createHRNode();
};

export const $replaceSlashWithBlock = (queryNode: TextNode | null, id: SlashBlockId) => {
  const parent = queryNode?.getParent();
  if (!$isParagraphNode(parent)) return;

  const block = $createSlashBlock(id);
  parent.replace(block);
  const nextParagraph = $createParagraphNode();
  block.insertAfter(nextParagraph);
  nextParagraph.select();
};
