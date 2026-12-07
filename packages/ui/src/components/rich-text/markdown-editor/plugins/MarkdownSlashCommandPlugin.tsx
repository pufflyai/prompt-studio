import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { LexicalTypeaheadMenuPlugin, type MenuTextMatch } from "@lexical/react/LexicalTypeaheadMenuPlugin";
import { Button } from "@ui-sdk/react/button";
import { Dialog, DialogBackdrop, DialogTitle } from "@ui-sdk/react/dialog";
import { Input } from "@ui-sdk/react/input";
import {
  $addUpdateTag,
  $createParagraphNode,
  $getNodeByKey,
  $getSelection,
  $isParagraphNode,
  $isRangeSelection,
  HISTORY_MERGE_TAG,
} from "lexical";
import { Code2, Image as ImageIcon, Minus, Table2 } from "lucide-react";
import { type ElementType, type FormEvent, type RefObject, useEffect, useId, useState } from "react";
import * as ReactDOM from "react-dom";
import { handleDialogAcceptShortcut } from "@/components/overlays/dialog-accept-shortcut";
import { ScopedDialogContent } from "@/components/overlays/scoped-dialog-content";
import { useUiPortalContainer } from "@/utils/ui-scope";
import { useScopedOpen } from "@/utils/use-scoped-open";
import { $createMarkdownImageNode } from "../../shared/nodes/MarkdownImageNode";
import { useTypeaheadScope } from "../../shared/use-typeahead-scope";
import { $replaceSlashWithBlock } from "./slash-command-blocks";

interface SlashCommandOption {
  id: "table" | "image" | "code" | "divider";
  key: string;
  label: string;
  icon: ElementType;
  setRefElement: (element: HTMLElement | null) => void;
}

const commandDefinitions: Array<Omit<SlashCommandOption, "key" | "setRefElement">> = [
  { id: "table", label: "Table", icon: Table2 },
  { id: "image", label: "Image", icon: ImageIcon },
  { id: "code", label: "Code block", icon: Code2 },
  { id: "divider", label: "Divider", icon: Minus },
];

const slashTrigger = (text: string): MenuTextMatch | null => {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return null;
  const anchorNode = selection.anchor.getNode();
  if (!$isParagraphNode(anchorNode.getParent()) || anchorNode.getPreviousSibling()) return null;

  const match = /^\/([a-z ]*)$/i.exec(text);
  if (!match) return null;

  return {
    leadOffset: 0,
    matchingString: match[1] ?? "",
    replaceableString: match[0],
  };
};

interface SlashCommandMenuProps {
  anchor: RefObject<HTMLElement | null>;
  options: SlashCommandOption[];
  selectedIndex: number | null;
  onSelect: (option: SlashCommandOption, index: number) => void;
  onHighlight: (index: number) => void;
}

const SlashCommandMenu = (props: SlashCommandMenuProps) => {
  const { anchor, options, selectedIndex, onSelect, onHighlight } = props;
  const active = useTypeaheadScope(anchor);
  const menuId = useId();

  useEffect(() => {
    if (active && selectedIndex !== null) {
      anchor.current?.querySelector(`[data-slash-index="${selectedIndex}"]`)?.scrollIntoView({ block: "nearest" });
    }
  }, [active, anchor, selectedIndex]);

  return (
    <div className="pstdio-markdown-slash-menu">
      <div className="pstdio-markdown-menu-label">Insert</div>
      {options.length === 0 ? <div className="pstdio-markdown-menu-label">No matching commands</div> : null}
      {options.map((option, index) => {
        const Icon = option.icon;
        return (
          <button
            key={option.id}
            ref={option.setRefElement}
            id={active ? `typeahead-item-${index}` : `${menuId}-typeahead-item-${index}`}
            data-slash-index={index}
            role="option"
            type="button"
            tabIndex={-1}
            aria-selected={selectedIndex === index}
            className="pstdio-markdown-menu-option"
            onMouseEnter={() => onHighlight(index)}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => onSelect(option, index)}
          >
            <Icon size={16} aria-hidden />
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
};

export const MarkdownSlashCommandPlugin = () => {
  const [editor] = useLexicalComposerContext();
  const [query, setQuery] = useState<string | null>(null);
  const [imageParagraphKey, setImageParagraphKey] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState("");
  const [imageAlt, setImageAlt] = useState("Image");
  const options = commandDefinitions
    .filter((option) => !query || option.label.toLowerCase().includes(query.toLowerCase()))
    .map((option) => ({ ...option, key: option.id, setRefElement: () => {} }));

  const closeImageDialog = () => {
    if (imageParagraphKey) {
      editor.update(
        () => {
          const paragraph = $getNodeByKey(imageParagraphKey);
          if ($isParagraphNode(paragraph)) paragraph.selectStart();
        },
        { tag: HISTORY_MERGE_TAG },
      );
    }

    setImageParagraphKey(null);
    setTimeout(() => editor.focus(), 0);
  };

  const container = useUiPortalContainer();
  const dialog = useScopedOpen({
    open: Boolean(imageParagraphKey),
    onOpenChange: ({ open }: { open: boolean }) => {
      if (!open && imageParagraphKey) closeImageDialog();
    },
  });
  const imageUrlId = useId();
  const imageAltId = useId();

  const insertImage = (event: FormEvent) => {
    event.preventDefault();
    if (!imageParagraphKey || !imageUrl.trim()) return;

    editor.update(
      () => {
        const paragraph = $getNodeByKey(imageParagraphKey);
        if ($isParagraphNode(paragraph)) {
          paragraph.splice(0, 0, [$createMarkdownImageNode(imageUrl.trim(), imageAlt.trim() || "Image")]);
          const nextParagraph = $createParagraphNode();
          paragraph.insertAfter(nextParagraph);
          nextParagraph.select();
        }
      },
      { tag: HISTORY_MERGE_TAG },
    );
    setImageParagraphKey(null);
    setTimeout(() => editor.focus(), 0);
  };

  return (
    <>
      <LexicalTypeaheadMenuPlugin<SlashCommandOption>
        onQueryChange={setQuery}
        triggerFn={slashTrigger}
        options={options}
        onSelectOption={(option, queryNode, closeMenu) => {
          if (option.id === "image") {
            const paragraph = queryNode?.getParent();
            const selection = $getSelection();
            if (!$isParagraphNode(paragraph) || !$isRangeSelection(selection)) return;

            // Typeahead text nodes can merge after this update. Keep the paragraph
            // as the insertion position and consume the command before opening the dialog.
            $addUpdateTag(HISTORY_MERGE_TAG);
            selection.anchor.set(paragraph.getKey(), 0, "element");
            selection.removeText();
            setImageUrl("");
            setImageAlt("Image");
            setImageParagraphKey(paragraph.getKey());
            closeMenu();
            return;
          }

          $addUpdateTag(HISTORY_MERGE_TAG);
          $replaceSlashWithBlock(queryNode, option.id);
          closeMenu();
        }}
        menuRenderFn={(anchorElementRef, menu) => {
          if (!anchorElementRef.current) return null;
          anchorElementRef.current.setAttribute("aria-label", "Insert content");
          return ReactDOM.createPortal(
            <SlashCommandMenu
              anchor={anchorElementRef}
              options={menu.options}
              selectedIndex={menu.selectedIndex}
              onHighlight={menu.setHighlightedIndex}
              onSelect={(option, index) => {
                menu.setHighlightedIndex(index);
                menu.selectOptionAndCleanUp(option);
              }}
            />,
            anchorElementRef.current,
          );
        }}
      />
      <Dialog container={container} open={dialog.open} onOpenChange={(open) => dialog.onOpenChange?.({ open })}>
        <DialogBackdrop />
        <ScopedDialogContent
          className="pstdio-markdown-image-dialog"
          initialFocus="[data-markdown-image-url]"
          finalFocus={() => editor.getRootElement()}
        >
          <form
            onSubmit={insertImage}
            onKeyDownCapture={(event) => {
              const form = event.currentTarget;
              handleDialogAcceptShortcut(event, () => form.requestSubmit(), Boolean(imageUrl.trim()));
            }}
          >
            <DialogTitle>Insert image</DialogTitle>
            <label htmlFor={imageUrlId}>Image URL</label>
            <Input
              id={imageUrlId}
              data-markdown-image-url=""
              required
              value={imageUrl}
              onChange={(event) => setImageUrl(event.target.value)}
            />
            <label htmlFor={imageAltId}>Alt text</label>
            <Input id={imageAltId} value={imageAlt} onChange={(event) => setImageAlt(event.target.value)} />
            <footer>
              <Button type="button" data-variant="ghost" onClick={closeImageDialog}>
                Cancel
              </Button>
              <Button type="submit" data-variant="primary" disabled={!imageUrl.trim()}>
                Insert image
              </Button>
            </footer>
          </form>
        </ScopedDialogContent>
      </Dialog>
    </>
  );
};
