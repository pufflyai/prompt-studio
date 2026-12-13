import { Box, Input, Text, useSlotRecipe } from "@chakra-ui/react";
import { ScopedDialog as Dialog, Portal, ScrollArea, useUiScope } from "@pstdio/ui";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore } from "../../model";
import { shortcutMenuEntries, shortcutPathLabels } from "../../model/controllers/keyboard/shortcut-menu";
import { runUserAction } from "../../model/shared/run-user-action";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { KeyboardChoices } from "./keyboard-choices";
import { KeyboardSequence } from "./keyboard-sequence";
import { focusKeyboardChoice, useKeyboardLayerKeys } from "./use-keyboard-layer-keys";
import { useKeyboardModeFocus } from "./use-keyboard-mode-focus";
import { useKeyboardPreview } from "./use-keyboard-preview";
import { useShortcutCatalog } from "./use-shortcut-catalog";

export const WorkbenchKeyboardLayer = (props: { workbench: WorkbenchCore }) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench } = props;
  const active = useUiScope()?.active ?? true;
  const state = useWorkbenchStore(workbench.keyboard.store, (state) => state);
  const { catalog } = useShortcutCatalog(workbench, active && (state.active || state.preview));
  useWorkbenchStore(workbench.layout.store, (state) => state.layout);
  const bubble = useSlotRecipe({ key: "keyboardBubble" })();
  const palette = useSlotRecipe({ key: "palette" })();
  const content = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLElement>(null);
  const queryInput = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [browseDirection, setBrowseDirection] = useState<string>();
  const selection = state.selection;
  const expanded = hovered || search || Boolean(browseDirection);
  useKeyboardModeFocus(workbench, state, content, heading);
  useKeyboardPreview(workbench);
  useKeyboardLayerKeys({
    workbench,
    content,
    heading,
    search: () => setSearch(true),
    browse: (direction, choicesVisible) => setBrowseDirection(choicesVisible ? "active" : direction),
  });
  useEffect(() => {
    if (!state.active) setHovered(false);
  }, [state.active]);
  // Each prefix and selector starts with neutral focus; completed navigation keeps its prefix.
  // biome-ignore lint/correctness/useExhaustiveDependencies: lastKey and availability changes must not reset browsing or search.
  useEffect(() => {
    setQuery("");
    setSearch(false);
    setBrowseDirection(undefined);
  }, [state.path, selection, state.active]);
  useEffect(() => {
    if (active && state.active && !search && !browseDirection)
      queueMicrotask(() => {
        if (workbench.activation.isActive()) heading.current?.focus({ preventScroll: true });
      });
  }, [active, state.active, search, browseDirection, workbench]);
  useLayoutEffect(() => {
    if (active && search) queryInput.current?.focus();
  }, [search, active]);
  useLayoutEffect(() => {
    if (active && browseDirection && browseDirection !== "active")
      focusKeyboardChoice(content.current, browseDirection);
  }, [browseDirection, active]);
  const entries = selection?.choices ?? shortcutMenuEntries(catalog, state.path);
  const filtered =
    search && !selection
      ? catalog
          .filter((shortcut) =>
            `${shortcut.label} ${shortcut.binding.sourceExtensionLabel ?? ""} ${shortcut.keys.join(" ")}`
              .toLowerCase()
              .includes(query.toLowerCase()),
          )
          .map((shortcut) => ({ key: shortcut.id, label: shortcut.label, disabled: shortcut.disabled }))
      : entries.filter((entry) => entry.label.toLowerCase().includes(query.toLowerCase()));
  const activate = (key: string) =>
    void runUserAction(workbench, "Keyboard shortcut", () => {
      if (selection) return workbench.keyboard.choose(key);
      return search ? workbench.keyboard.invoke(key) : workbench.keyboard.press(key);
    });
  const title = shortcutPathLabels(catalog, state.path).at(-1);
  const input =
    selection || search ? (
      <Input
        ref={queryInput}
        value={query}
        aria-label={translate("searchKeyboardChoices")}
        placeholder={translate("searchShortcutTargets")}
        variant="borderless"
        size="sm"
        onChange={(event) => setQuery(event.target.value)}
      />
    ) : null;
  const choices = <KeyboardChoices entries={filtered} search={search && !selection} onActivate={activate} />;
  if (selection)
    return (
      <Dialog.Root
        open={state.active}
        restoreFocus={false}
        initialFocusEl={() => heading.current}
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => {
          event.preventDefault();
          event.stopPropagation();
          workbench.keyboard.finish();
        }}
        onOpenChange={(details) => {
          if (!details.open) workbench.keyboard.finish();
        }}
      >
        <Dialog.Backdrop />
        <Dialog.Positioner css={palette.positioner}>
          <Dialog.Content ref={content} css={palette.content} aria-label={selection.title}>
            <Dialog.Header>
              <Dialog.Title
                ref={(node) => {
                  heading.current = node;
                }}
                tabIndex={-1}
              >
                {selection.title}
              </Dialog.Title>
            </Dialog.Header>
            {input}
            <Dialog.Body p="0">
              <ScrollArea maxH="palette-results-height" showHorizontalScrollbar={false}>
                {choices}
              </ScrollArea>
            </Dialog.Body>
          </Dialog.Content>
        </Dialog.Positioner>
      </Dialog.Root>
    );
  if (!state.active && !state.preview) return null;
  // The preview names the chord that enters shortcut mode, where sequences such as G → H work.
  if (!state.active)
    return (
      <Portal>
        <Box css={bubble.root} role="status" aria-label={translate("shortcutModeChord")}>
          <Box css={bubble.sequence}>
            <KeyboardSequence state={state} catalog={catalog} />
          </Box>
        </Box>
      </Portal>
    );
  return (
    <Portal>
      <Box
        ref={content}
        css={bubble.root}
        data-expanded={expanded}
        role="region"
        aria-label={translate("keyboardShortcutMode")}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        {expanded ? (
          <Box css={bubble.choices}>
            {title ? <Text css={bubble.title}>{title}</Text> : null}
            {input}
            <ScrollArea maxH="keyboard-bubble-results" showHorizontalScrollbar={false}>
              {choices}
              {!filtered.length ? <Text css={bubble.status}>{translate("noApplicableShortcuts")}</Text> : null}
            </ScrollArea>
          </Box>
        ) : null}
        <Box
          ref={(node: HTMLDivElement | null) => {
            heading.current = node;
          }}
          tabIndex={-1}
          css={bubble.sequence}
          role="status"
          aria-label={translate("pressedShortcutSequence")}
          aria-live="polite"
          aria-atomic="true"
        >
          <KeyboardSequence state={state} catalog={catalog} />
        </Box>
        {state.message ? (
          <Text role="status" css={bubble.status}>
            {state.message}
          </Text>
        ) : null}
      </Box>
    </Portal>
  );
};
