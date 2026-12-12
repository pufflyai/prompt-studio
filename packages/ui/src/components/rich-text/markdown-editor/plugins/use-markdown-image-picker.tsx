import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { DRAG_DROP_PASTE } from "@lexical/rich-text";
import {
  $addUpdateTag,
  $createParagraphNode,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isParagraphNode,
  $isRangeSelection,
  COMMAND_PRIORITY_HIGH,
  DRAGOVER_COMMAND,
  type LexicalEditor,
  mergeRegister,
  type NodeKey,
  type RangeSelection,
  SKIP_DOM_SELECTION_TAG,
} from "lexical";
import { useEffect, useRef, useState } from "react";
import { ActionErrorSlot } from "@/components/primitives/action-error-slot";
import { AlertMessage } from "@/components/primitives/alert";
import { type MarkdownImageFiles, markdownImageFileTypes } from "../../shared/markdown-image-files";
import { $createMarkdownImageNode } from "../../shared/nodes/MarkdownImageNode";

interface ImageInsertion {
  blockKey: NodeKey;
  selection: RangeSelection;
}

const $imageInsertion = () => {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return;
  const block =
    selection.anchor.getNode().getTopLevelElement() ??
    $getRoot().getChildAtIndex(Math.max(0, selection.anchor.offset - 1));
  if (block) return { blockKey: block.getKey(), selection: selection.clone() };
};

const insertFiles = async (
  editor: LexicalEditor,
  files: File[],
  at: ImageInsertion,
  storage: MarkdownImageFiles,
  setError: (message?: string) => void,
) => {
  const owner = editor.getRootElement();
  if (!editor.isEditable() || !owner) return;
  setError(undefined);
  const imageFiles = files.filter((file) => file.size > 0 && markdownImageFileTypes.includes(file.type));
  const results = await Promise.allSettled(
    imageFiles.map(async (file) => ({ ...(await storage.upload(file)), alt: file.name })),
  );
  const images = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
  if (!editor.isEditable() || editor.getRootElement() !== owner) {
    await Promise.allSettled(images.map((image) => image.discard()));
    return;
  }

  if (results.some((result) => result.status === "rejected")) {
    setError("Try adding the image again.");
  } else if (imageFiles.length !== files.length) {
    setError("Choose a valid PNG, JPEG, GIF, WebP, AVIF, BMP, or ICO file.");
  }
  if (images.length === 0) return;

  editor.update(() => {
    const currentSelection = $getSelection();
    const keepTyping = currentSelection?.is(at.selection) && owner.contains(owner.ownerDocument.activeElement);
    if (!keepTyping) $addUpdateTag(SKIP_DOM_SELECTION_TAG);

    let block = $getNodeByKey(at.blockKey) ?? $getRoot().getLastChild();
    for (const { source, alt } of images) {
      const image = $createMarkdownImageNode(source, alt);
      if ($isParagraphNode(block) && block.isEmpty()) {
        block.append(image);
        continue;
      }
      const paragraph = $createParagraphNode().append(image);
      if (block) block.insertAfter(paragraph);
      else $getRoot().append(paragraph);
      block = paragraph;
    }
    if (!keepTyping || !block) return;
    const next = $createParagraphNode();
    block.insertAfter(next);
    next.select();
  });
};

export const useMarkdownImagePicker = (imageFiles?: MarkdownImageFiles) => {
  const [editor] = useLexicalComposerContext();
  const inputRef = useRef<HTMLInputElement>(null);
  const pickedAt = useRef<ImageInsertion>(undefined);
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!imageFiles) return;
    return mergeRegister(
      editor.registerCommand(
        DRAGOVER_COMMAND,
        (event) => {
          if (!event.dataTransfer?.types.includes("Files")) return false;
          event.preventDefault();
          return true;
        },
        COMMAND_PRIORITY_HIGH,
      ),
      editor.registerCommand(
        DRAG_DROP_PASTE,
        (files) => {
          const at = $imageInsertion();
          if (!at) return false;
          void insertFiles(editor, files, at, imageFiles, setError);
          return true;
        },
        COMMAND_PRIORITY_HIGH,
      ),
    );
  }, [editor, imageFiles]);

  return {
    open: () => {
      pickedAt.current = $imageInsertion();
      inputRef.current?.click();
    },
    controls: imageFiles ? (
      <>
        <input
          ref={inputRef}
          type="file"
          hidden
          multiple
          accept={markdownImageFileTypes.join(",")}
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = "";
            const at = pickedAt.current;
            pickedAt.current = undefined;
            if (at && files.length) void insertFiles(editor, files, at, imageFiles, setError);
          }}
        />
        {error ? (
          <ActionErrorSlot>
            <AlertMessage compact status="error" title="Could not add image" onClose={() => setError(undefined)}>
              {error}
            </AlertMessage>
          </ActionErrorSlot>
        ) : null}
      </>
    ) : null,
  };
};
