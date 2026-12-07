import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Input as SdkInput } from "@ui-sdk/react/input";
import { useId, useState } from "react";
import { createWorkbench, resourceContextMenuPath } from "../../model";
import { PaletteParamsDialog } from "../command-palette/palette-params-dialog";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { RegionTabMenu } from "./region-tab-menu";
import { useTabContextMenu } from "./use-tab-context-menu";

const NoteTabActions = () => {
  const [result, setResult] = useState("No action run");
  const triggerId = useId();
  const { menu, show, onContextMenu } = useTabContextMenu(triggerId);
  const [workbench] = useState(() => {
    const instance = createWorkbench();
    const noteId = { type: "text" as const, label: "Note", required: true, resolvedFrom: "resource" as const };
    instance.commands.registerCommand(
      {
        id: "rename",
        label: "Rename note",
        params: { noteId, title: { type: "text", label: "Title", required: true } },
      },
      {
        execute: (args) => {
          const { noteId, title } = args as {
            noteId: string;
            title: string;
          };
          setResult(`Renamed ${noteId} to ${title}`);
        },
      },
    );
    instance.commands.registerCommand(
      { id: "delete", label: "Delete", params: { noteId } },
      {
        execute: (args) =>
          setResult(
            `Deleted ${
              (
                args as {
                  noteId: string;
                }
              ).noteId
            }`,
          ),
      },
    );
    instance.commands.registerCommand(
      { id: "nextRevision", label: "Next revision" },
      { execute: () => setResult((previous) => `${previous} → next`) },
    );
    instance.layout.registerMenuItem(resourceContextMenuPath("note"), {
      commandId: "nextRevision",
      closeOnSelect: false,
    });
    instance.resources.registerKind({ kind: "note", label: "Note" });
    instance.layout.registerMenuItem(resourceContextMenuPath("note"), {
      commandId: "rename",
      args: { title: "Existing title" },
    });
    instance.layout.registerMenuItem(resourceContextMenuPath("note"), { commandId: "delete" });
    return instance;
  });
  return (
    <div className="dashboard-stack" style={{ gap: "var(--ui-spacing)" }}>
      <SdkButton id={triggerId} onClick={(event) => show(event.currentTarget)} onContextMenu={onContextMenu}>
        Note actions
      </SdkButton>
      <p>{result}</p>
      <SdkInput aria-label="Draft outside the menu" placeholder="Keep focus here when dismissing the menu" />
      <RegionTabMenu
        menu={menu}
        label="Note"
        workbench={workbench}
        placement={{
          widgetId: "note-1",
          contributionId: "note-slot",
          resource: { type: "note", id: "note-1", label: "Existing title" },
        }}
        groups={[]}
      />
      <PaletteParamsDialog workbench={workbench} />
    </div>
  );
};
const meta = {
  title: "UI V1/Product/Workbench/Panels/Tab actions",
  component: NoteTabActions,
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider>
        <Story />
      </WorkbenchThemeProvider>
    ),
  ],
} satisfies CanvasMeta<typeof NoteTabActions>;
export default meta;
export const EditableTitleAndBoundResource: CanvasFrame<typeof meta> = {
  id: "pstdio-workbench-guides-tab-actions--editable-title-and-bound-resource",
};
