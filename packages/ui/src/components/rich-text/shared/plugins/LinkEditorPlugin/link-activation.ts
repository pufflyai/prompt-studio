import { $isLinkNode } from "@lexical/link";
import { $findMatchingParent } from "@lexical/utils";
import { $getSelection, $isRangeSelection, CLICK_COMMAND, COMMAND_PRIORITY_LOW, type LexicalEditor } from "lexical";
import type { MarkdownLinkOpener } from "../../markdown-link-opener-context";
import { getSelectedNode } from "./utils/getSelectedNode";
import { sanitizeUrl } from "./utils/url";

/** Cmd/Ctrl+click opens the link under the cursor. A plain click only places the cursor. */
export const registerLinkActivation = (editor: LexicalEditor, opener: () => MarkdownLinkOpener | undefined) =>
  editor.registerCommand(
    CLICK_COMMAND,
    (event) => {
      if (!event.metaKey && !event.ctrlKey) return false;
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return false;
      const linkNode = $findMatchingParent(getSelectedNode(selection), $isLinkNode);
      if (!$isLinkNode(linkNode)) return false;
      const href = sanitizeUrl(linkNode.getURL());
      // Host pages open in the app; the desktop window denies window.open for them.
      if (opener()?.(href)) event.preventDefault();
      else window.open(href, "_blank", "noopener,noreferrer");
      return true;
    },
    COMMAND_PRIORITY_LOW,
  );
