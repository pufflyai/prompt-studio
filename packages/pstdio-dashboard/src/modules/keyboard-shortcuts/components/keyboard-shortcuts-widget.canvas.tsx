import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ScopedDialogContent } from "@pstdio/ui";
import { Dialog } from "@ui-sdk/react/dialog";
import { createWorkbench } from "../../../workbench/model";
import { WorkbenchKeyboardShortcutsPanel } from "../../../workbench/shell/keybindings/keyboard-shortcuts-panel";

const workbench = createWorkbench();
workbench.resources.registerKind({ kind: "note", label: "Notes", extensionId: "pstdio.notes" });
workbench.commands.registerCommand({ id: "notes.create", label: "New note" }, { execute() {} });
workbench.keybindings.registerKeybinding({
  sourceExtensionId: "pstdio.notes",
  action: { kind: "command", commandId: "notes.create" },
  keybinding: "N",
  layer: "create",
});
workbench.commands.registerCommand(
  { id: "sessions.open", label: "Go to sessions", category: "Sessions" },
  { execute() {} },
);
workbench.keybindings.registerKeybinding({
  keybinding: "Alt+Shift+S",
  action: { kind: "command", commandId: "sessions.open" },
});
const meta = {
  title: "UI V1/Product/Help/Keyboard shortcuts",
  component: WorkbenchKeyboardShortcutsPanel,
  args: { workbench },
  decorators: [
    (Story) => (
      <Dialog open>
        <ScopedDialogContent aria-label="Keyboard shortcuts" style={{ width: "min(44rem, 100%)", padding: 0, gap: 0 }}>
          <Story />
        </ScopedDialogContent>
      </Dialog>
    ),
  ],
} satisfies CanvasMeta<typeof WorkbenchKeyboardShortcutsPanel>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const AssignedShortcuts: Story = {
  id: "help-keyboard-shortcuts--assigned-shortcuts",
};
export const FilteredResource: Story = {
  id: "help-keyboard-shortcuts--filtered-resource",
  args: { initialFilter: "Sessions" },
};
