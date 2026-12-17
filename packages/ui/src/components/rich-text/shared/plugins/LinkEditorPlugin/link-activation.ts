import { $isLinkNode } from "@lexical/link";
import { $findMatchingParent } from "@lexical/utils";
import {
  $getNearestNodeFromDOMNode,
  $getSelection,
  $isRangeSelection,
  CLICK_COMMAND,
  COMMAND_PRIORITY_LOW,
  isDOMNode,
  type LexicalEditor,
  type LexicalNode,
} from "lexical";
import type { MarkdownLinkOpener } from "../../markdown-link-opener-context";
import { getSelectedNode } from "./utils/getSelectedNode";
import { sanitizeUrl } from "./utils/url";

/** Cmd/Ctrl+click opens the link under the cursor. A plain click only places the cursor. */
export const registerLinkActivation = (editor: LexicalEditor, opener: () => MarkdownLinkOpener | undefined) =>
  editor.registerCommand(
    CLICK_COMMAND,
    (event) => {
      if (!event.metaKey && !event.ctrlKey) return false;
      // Lexical updates its selection after the click, so the clicked element names the link.
      const target = isDOMNode(event.target) ? $getNearestNodeFromDOMNode(event.target) : null;
      const selection = $getSelection();
      const node: LexicalNode | null = target ?? ($isRangeSelection(selection) ? getSelectedNode(selection) : null);
      if (!node) return false;
      const linkNode = $findMatchingParent(node, $isLinkNode);
      if (!$isLinkNode(linkNode)) return false;
      const href = sanitizeUrl(linkNode.getURL());
      // Host pages open in the app; the desktop window denies window.open for them.
      if (opener()?.(href)) event.preventDefault();
      else window.open(href, "_blank", "noopener,noreferrer");
      return true;
    },
    COMMAND_PRIORITY_LOW,
  );
