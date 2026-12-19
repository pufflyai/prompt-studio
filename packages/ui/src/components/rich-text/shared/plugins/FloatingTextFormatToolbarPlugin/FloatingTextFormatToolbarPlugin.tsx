import "./FloatingTextFormatToolbarPlugin.css";

import { Box, HStack, Separator } from "@chakra-ui/react";
import { $isAutoLinkNode, $isLinkNode, TOGGLE_LINK_COMMAND } from "@lexical/link";
import {
  INSERT_CHECK_LIST_COMMAND,
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
  REMOVE_LIST_COMMAND,
} from "@lexical/list";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { useLexicalEditable } from "@lexical/react/useLexicalEditable";
import { $createHeadingNode, $createQuoteNode, type HeadingTagType } from "@lexical/rich-text";
import { $setBlocksType } from "@lexical/selection";
import { $findMatchingParent, mergeRegister } from "@lexical/utils";
import {
  $createParagraphNode,
  $getSelection,
  $isRangeSelection,
  CLICK_COMMAND,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_HIGH,
  type LexicalEditor,
  SELECTION_CHANGE_COMMAND,
} from "lexical";
import type React from "react";
import { type Dispatch, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useUiScope } from "@/utils/ui-scope";
import { TOGGLE_LINK_EDIT_MODE_COMMAND } from "../LinkEditorPlugin/commands";
import { getSelectedNode } from "../LinkEditorPlugin/utils/getSelectedNode";
import { setFloatingElemPos } from "../LinkEditorPlugin/utils/setFloatingElemPos";
import { FloatingToolbarButtons } from "./floating-toolbar-buttons";
import { type BlockType, resolveBlockTypeFromAnchor } from "./resolve-block-type";
import { shouldShowFloatingToolbar } from "./should-show-floating-toolbar";
import { registerStrikethroughShortcut } from "./strikethrough-shortcut";

// Increase the vertical gap (negative places it below the selection) to avoid overlap
const GAP = -4;

const selectionFlags = (selection: ReturnType<typeof $getSelection>, native: Selection | null, nativeOnly: boolean) => {
  if (nativeOnly)
    return {
      hasSelection: Boolean(native?.rangeCount),
      isRangeSelection: Boolean(native?.rangeCount),
      isCollapsed: Boolean(native?.isCollapsed),
    };
  return {
    hasSelection: selection !== null,
    isRangeSelection: $isRangeSelection(selection),
    isCollapsed: $isRangeSelection(selection) && selection.isCollapsed(),
  };
};

function FloatingTextToolbar({
  editor,
  anchorElem,
  isToolbarActive,
  setIsToolbarActive,
  children,
}: {
  children?: React.ReactNode;
  editor: LexicalEditor;
  anchorElem: HTMLElement;
  isToolbarActive: boolean;
  setIsToolbarActive: Dispatch<boolean>;
}): React.JSX.Element {
  const editable = useLexicalEditable();
  const surfaceActive = useUiScope()?.active ?? true;
  const editorRef = useRef<HTMLDivElement | null>(null);
  const [blockType, setBlockType] = useState<BlockType>("paragraph");
  const [isBold, setIsBold] = useState(false);
  const [isItalic, setIsItalic] = useState(false);
  const [isUnderline, setIsUnderline] = useState(false);
  const [isStrikethrough, setIsStrikethrough] = useState(false);
  const [isCode, setIsCode] = useState(false);
  const [isLink, setIsLink] = useState(false);
  const isPointerSelectingRef = useRef(false);
  const updateFloatingToolbarRef = useRef<() => boolean | undefined>(() => undefined);

  const formatHeading = (headingSize: HeadingTagType) => {
    editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return;

      if (blockType === headingSize) {
        $setBlocksType(selection, $createParagraphNode);
        return;
      }

      $setBlocksType(selection, () => $createHeadingNode(headingSize));
    });
  };

  const formatList = (type: "bullet" | "number" | "check") => {
    if (blockType === type) {
      editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
      return;
    }
    const command = {
      bullet: INSERT_UNORDERED_LIST_COMMAND,
      number: INSERT_ORDERED_LIST_COMMAND,
      check: INSERT_CHECK_LIST_COMMAND,
    }[type];
    editor.dispatchCommand(command, undefined);
  };

  const formatQuote = () => {
    editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return;

      if (blockType === "quote") {
        $setBlocksType(selection, $createParagraphNode);
        return;
      }

      $setBlocksType(selection, $createQuoteNode);
    });
  };

  const insertLink = () => {
    if (isLink) {
      editor.dispatchCommand(TOGGLE_LINK_COMMAND, null);
      return;
    }
    editor.dispatchCommand(TOGGLE_LINK_EDIT_MODE_COMMAND, true);
  };

  const updateToolbar = () => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection)) return;

    setIsBold(selection.hasFormat("bold"));
    setIsItalic(selection.hasFormat("italic"));
    setIsUnderline(selection.hasFormat("underline"));
    setIsStrikethrough(selection.hasFormat("strikethrough"));
    setIsCode(selection.hasFormat("code"));

    const node = getSelectedNode(selection);
    const linkParent = $findMatchingParent(node, $isLinkNode);
    const autoLinkParent = $findMatchingParent(node, $isAutoLinkNode);
    setIsLink(linkParent !== null || autoLinkParent !== null);

    const nextBlockType = resolveBlockTypeFromAnchor(selection.anchor.getNode());
    if (nextBlockType) {
      setBlockType(nextBlockType);
    }
  };

  updateFloatingToolbarRef.current = () => {
    const selection = $getSelection();
    const editorElem = editorRef.current;
    const nativeSelection = window.getSelection();

    if (editorElem === null) {
      return;
    }

    const rootElement = editor.getRootElement();
    const hasNativeSelection = nativeSelection !== null;
    const hasNativeRange = hasNativeSelection && nativeSelection.rangeCount > 0;
    const nativeOnly = !editor.isEditable() && Boolean(children);
    const isAnchorInsideEditor = Boolean(rootElement?.contains(hasNativeSelection ? nativeSelection.anchorNode : null));

    if (
      shouldShowFloatingToolbar({
        ...selectionFlags(selection, nativeSelection, nativeOnly),
        hasNativeSelection,
        hasNativeRange,
        isAnchorInsideEditor,
        isEditorEditable: editor.isEditable() || Boolean(children),
        isPointerSelecting: isPointerSelectingRef.current,
      }) &&
      nativeSelection
    ) {
      const domRect: DOMRect | undefined = nativeSelection.getRangeAt(0).getBoundingClientRect();

      if (domRect) {
        // Anchor to the bottom of the selection to avoid overlap with tall selections
        const bottomRect = new DOMRect(domRect.left, domRect.bottom, 0, 0);
        setFloatingElemPos(bottomRect, editorElem, anchorElem, GAP, undefined, "legacy", "viewport");
      }

      setIsToolbarActive(true);
    } else {
      if (rootElement !== null) {
        setFloatingElemPos(null, editorElem, anchorElem, undefined, undefined, "legacy", "viewport");
      }
      setIsToolbarActive(false);
    }

    updateToolbar();

    return true;
  };

  useEffect(() => {
    const rootElement = editor.getRootElement();
    if (!rootElement) return;

    const ownerDocument = rootElement.ownerDocument;
    const startPointerSelection = () => {
      isPointerSelectingRef.current = true;
      setIsToolbarActive(false);
    };
    const finishPointerSelection = () => {
      if (!isPointerSelectingRef.current) return;

      isPointerSelectingRef.current = false;
      editor.getEditorState().read(() => {
        updateFloatingToolbarRef.current();
      });
    };

    rootElement.addEventListener("pointerdown", startPointerSelection);
    ownerDocument.addEventListener("pointerup", finishPointerSelection);
    ownerDocument.addEventListener("pointercancel", finishPointerSelection);

    return () => {
      rootElement.removeEventListener("pointerdown", startPointerSelection);
      ownerDocument.removeEventListener("pointerup", finishPointerSelection);
      ownerDocument.removeEventListener("pointercancel", finishPointerSelection);
    };
  }, [editor, setIsToolbarActive]);

  useEffect(() => {
    const ownerDocument = anchorElem.ownerDocument;

    const update = () => {
      editor.getEditorState().read(() => {
        updateFloatingToolbarRef.current();
      });
    };

    window.addEventListener("resize", update);
    ownerDocument.addEventListener("selectionchange", update);
    // Scroll does not bubble; capture it from the editor and its scrollable ancestors.
    ownerDocument.addEventListener("scroll", update, true);

    return () => {
      window.removeEventListener("resize", update);
      ownerDocument.removeEventListener("selectionchange", update);
      ownerDocument.removeEventListener("scroll", update, true);
    };
  }, [anchorElem, editor]);

  useEffect(() => {
    return mergeRegister(
      editor.registerUpdateListener(({ editorState }) => {
        editorState.read(() => {
          updateFloatingToolbarRef.current();
        });
      }),
      editor.registerCommand(
        SELECTION_CHANGE_COMMAND,
        (_payload) => {
          updateFloatingToolbarRef.current();
          return false;
        },
        COMMAND_PRIORITY_CRITICAL,
      ),
      editor.registerCommand(
        CLICK_COMMAND,
        (_payload) => {
          const selection = $getSelection();
          if ($isRangeSelection(selection)) {
            updateFloatingToolbarRef.current();
          }
          return false;
        },
        COMMAND_PRIORITY_HIGH,
      ),
      registerStrikethroughShortcut(editor),
    );
  }, [editor]);

  return (
    <Box
      hidden={!surfaceActive}
      inert={!isToolbarActive}
      ref={editorRef}
      zIndex="tooltip"
      className={`floating-text-format-toolbar ${isToolbarActive ? "active" : ""}`}
    >
      {editable ? (
        <FloatingToolbarButtons
          editor={editor}
          blockType={blockType}
          isBold={isBold}
          isItalic={isItalic}
          isUnderline={isUnderline}
          isStrikethrough={isStrikethrough}
          isCode={isCode}
          isLink={isLink}
          formatHeading={formatHeading}
          formatList={formatList}
          formatQuote={formatQuote}
          insertLink={insertLink}
        />
      ) : null}
      {children ? (
        <HStack gap="0.5" role="group" aria-label="Selection actions">
          {editable && (
            <Separator
              orientation="vertical"
              height="4"
              mx="xs"
              borderColor="border.subtle"
              css={{ "&:only-child": { display: "none" } }}
            />
          )}
          {children}
        </HStack>
      ) : null}
    </Box>
  );
}

export function FloatingTextFormatToolbarPlugin({
  anchorElem = document.body,
  children,
}: {
  anchorElem?: HTMLElement;
  children?: React.ReactNode;
}): React.JSX.Element | null {
  const [editor] = useLexicalComposerContext();
  const [isToolbarActive, setIsToolbarActive] = useState(false);

  return createPortal(
    <FloatingTextToolbar
      editor={editor}
      anchorElem={anchorElem}
      isToolbarActive={isToolbarActive}
      setIsToolbarActive={setIsToolbarActive}
    >
      {children}
    </FloatingTextToolbar>,
    document.body,
  );
}
