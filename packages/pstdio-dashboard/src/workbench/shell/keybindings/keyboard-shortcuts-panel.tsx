import { ListRow, SearchModalContent } from "@pstdio/ui";
import { Fragment, useState } from "react";
import type { WorkbenchCore } from "../../model";
import type { ResolvedShortcut } from "../../model/controllers/keyboard/shortcut-catalog";
import { shortcutDisplayKeys, shortcutOpeningChord } from "../../model/controllers/keyboard/shortcut-menu";
import { createShortcutReference } from "../../model/controllers/keyboard/shortcut-reference";
import { WorkbenchIcon } from "../shared/icon";
import { WorkbenchShortcutKeys } from "./shortcut-keys";
import { useShortcutCatalog } from "./use-shortcut-catalog";

const ShortcutRow = (props: {
  entry: ReturnType<typeof createShortcutReference>[number];
  openingChord: string;
  catalog: ResolvedShortcut[];
}) => {
  const { entry, openingChord, catalog } = props;
  return (
    <fieldset aria-label={entry.label} className="dashboard-stack" style={{ gap: 0 }}>
      <ListRow
        variant="full-width"
        label={entry.label}
        disabled={entry.disabled}
        endContent={
          <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)" }}>
            {entry.shortcuts.map((shortcut) => (
              <WorkbenchShortcutKeys
                key={shortcut.id}
                shortcut={shortcut}
                openingChord={openingChord}
                catalog={catalog}
              />
            ))}
          </div>
        }
      />
    </fieldset>
  );
};

interface KeyboardShortcutsPanelProps {
  workbench: WorkbenchCore;
  initialFilter?: string;
  ownerLabels?: Record<string, string>;
}

export const WorkbenchKeyboardShortcutsPanel = (props: KeyboardShortcutsPanelProps) => {
  const { workbench, initialFilter = "", ownerLabels = {} } = props;
  const [query, setQuery] = useState(initialFilter);
  const { catalog } = useShortcutCatalog(workbench);
  const openingChord = shortcutOpeningChord(catalog);
  const entries = createShortcutReference(workbench, catalog, ownerLabels);
  const filtered = entries.filter((entry) =>
    `${entry.label} ${entry.group} ${entry.shortcuts.map((shortcut) => `${shortcut.id} ${shortcut.binding.sourceExtensionId ?? ""} ${shortcut.binding.sourceExtensionLabel ?? ""} ${shortcutDisplayKeys(shortcut, openingChord, catalog).join(" ")}`).join(" ")}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  return (
    <SearchModalContent
      title="Keyboard shortcuts"
      searchValue={query}
      searchPlaceholder="Search keyboard shortcuts"
      searchIcon={<WorkbenchIcon name="search" size={16} />}
      scrollAreaProps={{ maxH: "palette-results-height" }}
      onSearchChange={setQuery}
    >
      <div className="dashboard-stack" style={{ gap: 0 }}>
        {filtered.map((entry, index) => (
          <Fragment key={entry.id}>
            {entry.group !== filtered[index - 1]?.group ? (
              <h3
                className="dashboard-label-caption"
                style={{
                  fontWeight: 500,
                  color: "var(--ui-muted-foreground)",
                  paddingInline: "var(--pstdio-space-lg)",
                  paddingTop: "var(--pstdio-space-md)",
                  paddingBottom: "var(--pstdio-space-xs)",
                }}
              >
                {entry.group}
              </h3>
            ) : null}
            <ShortcutRow entry={entry} openingChord={openingChord} catalog={catalog} />
          </Fragment>
        ))}
        {!filtered.length ? (
          <p
            className="dashboard-text-small"
            style={{
              fontWeight: 400,
              color: "var(--ui-muted-foreground)",
              paddingInline: "var(--pstdio-space-lg)",
              paddingBlock: "var(--pstdio-space-xl)",
            }}
          >
            No matching shortcuts.
          </p>
        ) : null}
      </div>
    </SearchModalContent>
  );
};
