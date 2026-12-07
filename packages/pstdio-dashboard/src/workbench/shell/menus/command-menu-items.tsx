import { PaletteShortcut, Tooltip, type TreeListActionMenuItem } from "@pstdio/ui";
import type { KeybindingSequence, WorkbenchCoreContributionContext } from "../../model";
import { reportUserActionError } from "../../model/shared/run-user-action";
import { WorkbenchShortcutHint } from "../keybindings/shortcut-hint";
import { WorkbenchIcon } from "../shared/icon";
import { type MenuEntry, type ResolveMenuEntriesInput, resolveMenuEntries, withLeadingSeparator } from "./menu-entries";
export interface CreateMenuItemsInput extends ResolveMenuEntriesInput {
  onCommandError?: (error: unknown) => void;
}

const createMenuIcon = (input: { icon?: string; iconSrc?: string }) => {
  const { icon, iconSrc } = input;
  if (iconSrc) {
    return (
      <div
        style={{
          width: "16px",
          height: "16px",
          backgroundColor: "white",
          borderRadius: "4px",
          padding: "1px",
          display: "grid",
          placeItems: "center",
        }}
      >
        <img
          src={iconSrc}
          alt=""
          aria-hidden="true"
          width={14}
          height={14}
          style={{ display: "block", width: "100%", height: "100%", objectFit: "contain" }}
        />
      </div>
    );
  }

  return icon ? <WorkbenchIcon name={icon} /> : undefined;
};

export const createMenuEndContent = (input: {
  external?: boolean;
  binding?: KeybindingSequence;
  disabledReason?: string;
}) => {
  const { binding, external, disabledReason } = input;
  if (disabledReason)
    return (
      <Tooltip content={disabledReason}>
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: Focus reveals the disabled reason. */}
        <span role="img" tabIndex={0} aria-label={disabledReason}>
          <WorkbenchIcon name="Info" />
        </span>
      </Tooltip>
    );
  if (external) return <WorkbenchIcon name="ArrowUpRight" size={14} color="fg.muted" />;
  if (binding) return <PaletteShortcut binding={binding} />;
  return undefined;
};

const toMenuItem = (
  workbench: WorkbenchCoreContributionContext,
  entry: MenuEntry,
  onCommandError: CreateMenuItemsInput["onCommandError"],
): TreeListActionMenuItem => ({
  id: entry.id,
  label: entry.label,
  group: entry.group,
  selected: entry.selected,
  closeOnSelect: entry.closeOnSelect,
  commandId: entry.commandId,
  description: entry.description,
  icon: createMenuIcon(entry),
  endContent: (
    <WorkbenchShortcutHint workbench={workbench} action={entry.action}>
      {createMenuEndContent({
        external: entry.external,
        disabledReason: entry.disabledReason,
      })}
    </WorkbenchShortcutHint>
  ),
  disabled: entry.disabled,
  readOnly: entry.readOnly,
  separatorBefore: entry.separatorBefore,
  runOnSelect: entry.runOnSelect,
  onAction: entry.run
    ? () => {
        void entry.run?.().catch((error) => {
          if (onCommandError) onCommandError(error);
          else reportUserActionError(workbench, entry.label, error);
        });
      }
    : undefined,
});

export const createMenuItemGroups = (input: CreateMenuItemsInput) => {
  const entries = resolveMenuEntries(input);
  const itemsWhere = (kernel: boolean) =>
    entries
      .filter((entry) => entry.kernel === kernel)
      .map((entry) => toMenuItem(input.workbench, entry, input.onCommandError));
  return { regularItems: itemsWhere(false), kernelItems: itemsWhere(true) };
};

export const createMenuItems = (input: CreateMenuItemsInput) => {
  const { regularItems, kernelItems } = createMenuItemGroups(input);
  return [...regularItems, ...withLeadingSeparator(kernelItems, regularItems.length > 0)];
};
