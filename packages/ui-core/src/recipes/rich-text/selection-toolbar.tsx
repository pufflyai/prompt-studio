import { $isLinkNode, TOGGLE_LINK_COMMAND } from "@lexical/link";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { position } from "@ui-sdk/core";
import { Button } from "@ui-sdk/react/button";
import { Input, InputGroup } from "@ui-sdk/react/input";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { Toolbar, ToolbarButton } from "@ui-sdk/react/toolbar";
import { $getNodeByKey, $setSelection, type NodeKey, type RangeSelection } from "lexical";
import { Check, Link } from "lucide-react";
import { Fragment, useLayoutEffect, useRef, useState } from "react";
import { Bubble } from "../../components/bubble";
import { IconButtonTooltip } from "../../components/icon-button";
import type { RichTextBehavior } from "./behaviors";
import { BubbleSeparator, FormattingActions } from "./formatting-actions";
import { safeLink } from "./markdown";
import { useSelectionBubble } from "./use-selection-bubble";
export const SelectionToolbar = ({ behaviors }: { behaviors: readonly RichTextBehavior[] }) => {
  const [editor] = useLexicalComposerContext();
  const [linkOpen, setLinkOpen] = useState(false);
  const [url, setUrl] = useState("");
  const selection = useRef<RangeSelection | null>(null);
  const editingKey = useRef<NodeKey | null>(null);
  const { range, toolbar, savedSelection, dismiss } = useSelectionBubble(editor, linkOpen);
  useLayoutEffect(() => {
    if (!range || !toolbar.current) return;
    return position(range, toolbar.current, { side: "top", align: "center", sideOffset: 4 });
  }, [range, toolbar]);

  if (!range) return null;
  const currentLink = editor.getEditorState().read(() => {
    const selected = savedSelection.current;
    if (!selected) return null;
    const anchor = $getNodeByKey(selected.anchor.key)?.getParents().find($isLinkNode);
    const focus = $getNodeByKey(selected.focus.key)?.getParents().find($isLinkNode);
    return anchor && focus && anchor.is(focus) ? { key: anchor.getKey(), url: anchor.getURL() } : null;
  });
  const linkLabel = currentLink ? "Edit link" : "Insert link";
  const finishLink = (href?: string) => {
    editor.update(
      () => {
        const selected = selection.current;
        if (!selected || !$getNodeByKey(selected.anchor.key) || !$getNodeByKey(selected.focus.key)) return;
        $setSelection(selected.clone());
        if (href) {
          const node = editingKey.current ? $getNodeByKey(editingKey.current) : null;
          if ($isLinkNode(node)) node.setURL(href);
          else editor.dispatchCommand(TOGGLE_LINK_COMMAND, href);
        }
      },
      { discrete: true },
    );
    setLinkOpen(false);
  };
  return (
    <Popover
      open={linkOpen}
      onOpenChange={(open, details) => {
        if (open) {
          selection.current = savedSelection.current;
          editingKey.current = currentLink?.key ?? null;
          setUrl(currentLink?.url ?? "");
        } else if (details.reason === "escape-key") {
          finishLink();
          return;
        }
        setLinkOpen(open);
      }}
    >
      <Toolbar
        ref={toolbar}
        style={linkOpen ? { visibility: "hidden" } : undefined}
        onClickCapture={() => {
          if (
            !linkOpen &&
            savedSelection.current &&
            toolbar.current?.contains(toolbar.current.ownerDocument.activeElement)
          ) {
            editor.update(() => $setSelection(savedSelection.current?.clone() ?? null), { discrete: true });
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !linkOpen) {
            event.preventDefault();
            editor.focus();
            dismiss();
          }
        }}
        aria-label="Text formatting"
        className="pstdio-bubble pstdio-rich-toolbar"
        onMouseDown={(event) => {
          if (!linkOpen) event.preventDefault();
        }}
      >
        <FormattingActions />
        <IconButtonTooltip delay={0} label={linkLabel}>
          <PopoverTrigger>
            <Link />
          </PopoverTrigger>
        </IconButtonTooltip>
        {behaviors.some((behavior) => behavior.Toolbar || behavior.selectionAction) && <BubbleSeparator />}
        {behaviors.map(({ id, Toolbar: BehaviorToolbar, selectionAction }) => (
          <Fragment key={id}>
            {BehaviorToolbar && <BehaviorToolbar />}
            {selectionAction && (
              <ToolbarButton
                className="pstdio-rich-named-action"
                onClick={() => {
                  const text = editor.getEditorState().read(() => savedSelection.current?.getTextContent());
                  if (text) selectionAction.onSelect(text);
                }}
              >
                {selectionAction.icon}
                {selectionAction.label}
              </ToolbarButton>
            )}
          </Fragment>
        ))}
      </Toolbar>
      <PopoverContent
        render={<Bubble />}
        className="pstdio-rich-link-bubble"
        aria-label={linkLabel}
        anchor={range}
        side="top"
        align="center"
        sideOffset={4}
        initialFocus="input"
        finalFocus="none"
      >
        <form
          className="pstdio-rich-link-form"
          onSubmit={(event) => {
            event.preventDefault();
            const href = url.trim();
            if (safeLink(href)) finishLink(href);
          }}
        >
          <InputGroup>
            <Link aria-hidden="true" />
            <Input
              aria-label="Link URL"
              inputMode="url"
              autoComplete="url"
              spellCheck={false}
              placeholder="Paste or type a URL"
              value={url}
              onValueChange={setUrl}
            />
          </InputGroup>
          <IconButtonTooltip label="Apply link">
            <Button type="submit" disabled={!safeLink(url.trim())}>
              <Check />
            </Button>
          </IconButtonTooltip>
        </form>
      </PopoverContent>
    </Popover>
  );
};
