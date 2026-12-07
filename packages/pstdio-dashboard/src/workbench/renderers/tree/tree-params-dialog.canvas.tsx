import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useRef, useState } from "react";

import { createWorkbench } from "../../model";
import { WorkbenchActionErrors } from "../../shell/notifications/action-errors";
import { WorkbenchThemeProvider } from "../../shell/theme/workbench-theme-provider";
import type { TreeActionParamsRequest } from "./tree-actions";
import { TreeParamsDialog } from "./tree-params-dialog";

const PendingTreeRename = () => {
  const [workbench] = useState(() => createWorkbench());
  const pending = useRef<(error: Error) => void>(undefined);
  const [request, setRequest] = useState<TreeActionParamsRequest | null>(null);
  return (
    <WorkbenchThemeProvider>
      <div className="dashboard-stack" style={{ gap: "var(--ui-spacing)" }}>
        <SdkButton
          onClick={() =>
            setRequest({
              request: {
                record: {
                  command: {
                    id: "rename-note",
                    label: "Rename note",
                    params: { title: { type: "text", label: "Title", required: true } },
                    resourceMutation: { kind: "rename", resourceType: "note", idParam: "noteId", labelParam: "title" },
                  },
                },
                label: "Rename note",
                args: { noteId: "note", title: "Research" },
              },
              run: () =>
                new Promise((_, reject) => {
                  pending.current = reject;
                }),
            })
          }
        >
          Rename note
        </SdkButton>
        <SdkButton onClick={() => pending.current?.(new Error("Save failed"))}>Fail save</SdkButton>
        <WorkbenchActionErrors workbench={workbench} target="region:main" />
        <TreeParamsDialog
          request={request}
          workbench={workbench}
          onClose={() => setRequest((current) => (current === request ? null : current))}
        />
      </div>
    </WorkbenchThemeProvider>
  );
};
const meta = {
  title: "UI V1/Product/Workbench/Navigation/Tree/Tree rename parameters",
  component: PendingTreeRename,
} satisfies CanvasMeta<typeof PendingTreeRename>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const PendingSave: Story = {
  id: "research--pending-save",
};
