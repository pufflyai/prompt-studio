import { Portal, useUiPortalContainer, useUiScope } from "@pstdio/ui";
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { Input as SdkInput } from "@ui-sdk/react/input";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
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
  const { workbench } = props;
  const active = useUiScope()?.active ?? true;
  const state = useWorkbenchStore(workbench.keyboard.store, (state) => state);
  const { catalog } = useShortcutCatalog(workbench, active && (state.active || state.preview));
  useWorkbenchStore(workbench.layout.store, (state) => state.layout);
  const container = useUiPortalContainer();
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
  const filtered = filterChoices(entries, catalog, query, search && !selection);
  const activate = (key: string) =>
    void runUserAction(workbench, "Keyboard shortcut", () => {
      if (selection) return workbench.keyboard.choose(key);
      return search ? workbench.keyboard.invoke(key) : workbench.keyboard.press(key);
    });
  const title = shortcutPathLabels(catalog, state.path).at(-1);
  const input =
    selection || search ? (
      <SdkInput
        ref={queryInput}
        value={query}
        aria-label="Search keyboard choices"
        placeholder="Search by action, resource, or panel"
        data-variant="ghost"
        data-size="sm"
        onChange={(event) => setQuery(event.target.value)}
      />
    ) : null;
  const choices = <KeyboardChoices entries={filtered} search={search && !selection} onActivate={activate} />;
  const finishSelection = (open: boolean) => {
    if (!open) workbench.keyboard.finish();
  };
  if (selection)
    return (
      <Dialog
        container={container}
        open={active && state.active}
        closeOnOutsidePress={false}
        onOpenChange={finishSelection}
      >
        <DialogBackdrop />

        <DialogContent
          initialFocus={() => heading.current}
          finalFocus="none"
          ref={content}
          className="workbench-keyboard-picker"
          aria-label={selection.title}
        >
          <header>
            <DialogTitle
              ref={(node) => {
                heading.current = node;
              }}
              tabIndex={-1}
            >
              {selection.title}
            </DialogTitle>
          </header>
          {input}

          <div className="workbench-keyboard-results" style={{ maxHeight: "24rem" }}>
            {choices}
          </div>
        </DialogContent>
      </Dialog>
    );
  if (!state.active && !state.preview) return null;
  // The preview names the chord that enters shortcut mode, where sequences such as G → H work.
  if (!state.active)
    return (
      <Portal>
        <div className="workbench-keyboard-root" role="status" aria-label="Shortcut mode chord">
          <div className="workbench-keyboard-sequence">
            <KeyboardSequence state={state} catalog={catalog} />
          </div>
        </div>
      </Portal>
    );
  return (
    <Portal>
      <section
        ref={(node) => {
          content.current = node as HTMLDivElement | null;
        }}
        className="workbench-keyboard-root"
        data-expanded={expanded}
        aria-label="Keyboard shortcut mode"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        {expanded ? (
          <div className="workbench-keyboard-choices">
            {title ? <p className="workbench-keyboard-title">{title}</p> : null}
            {input}
            <div className="workbench-keyboard-results" style={{ maxHeight: "min(50dvh, 24rem)" }}>
              {choices}
              {!filtered.length ? <p className="workbench-keyboard-status">No applicable shortcuts.</p> : null}
            </div>
          </div>
        ) : null}
        <div
          ref={(node: HTMLDivElement | null) => {
            heading.current = node;
          }}
          tabIndex={-1}
          className="workbench-keyboard-sequence"
          role="status"
          aria-label="Pressed shortcut sequence"
          aria-live="polite"
          aria-atomic="true"
        >
          <KeyboardSequence state={state} catalog={catalog} />
        </div>
        {state.message ? (
          <p role="status" className="workbench-keyboard-status">
            {state.message}
          </p>
        ) : null}
      </section>
    </Portal>
  );
};

const filterChoices = (
  entries: readonly { key: string; label: string; disabled?: boolean }[],
  catalog: ReturnType<typeof useShortcutCatalog>["catalog"],
  query: string,
  searchCatalog: boolean,
) =>
  searchCatalog
    ? catalog
        .filter((shortcut) =>
          `${shortcut.label} ${shortcut.binding.sourceExtensionLabel ?? ""} ${shortcut.keys.join(" ")}`
            .toLowerCase()
            .includes(query.toLowerCase()),
        )
        .map((shortcut) => ({ key: shortcut.id, label: shortcut.label, disabled: shortcut.disabled }))
    : entries.filter((entry) => entry.label.toLowerCase().includes(query.toLowerCase()));
