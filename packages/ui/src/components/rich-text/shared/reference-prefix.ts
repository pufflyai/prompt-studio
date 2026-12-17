import { $getRoot, type TextNode } from "lexical";
import { $getTextContent } from "../prompt-input/utils";

// Read through the same serializer used on submit. A plain-text walk loses
// Markdown code and link boundaries, which changes the occurrence number.
export const $referencePrefix = (node: TextNode, readDraft = () => $getTextContent($getRoot()), caret?: number) => {
  const marker = crypto.randomUUID();
  const query = node.getTextContent();
  const writable = node.setTextContent(
    caret === undefined ? marker : query.slice(0, caret) + marker + query.slice(caret),
  );
  try {
    const draft = readDraft();
    const offset = draft.indexOf(marker);
    return offset < 0 ? null : draft.slice(0, offset);
  } finally {
    writable.setTextContent(query);
  }
};
