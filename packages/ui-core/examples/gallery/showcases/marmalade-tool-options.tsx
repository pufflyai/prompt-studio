import { Breadcrumb, ColorEditor, Toggle } from "@pstdio/ui-core/components";
import { ToolbarSpacer, WorkbenchIconButton, WorkbenchToolbar } from "@pstdio/ui-core/workbench";
import { Image, Redo2, Undo2 } from "lucide-react";
import { isDrawTool, marmaladeTools, type Tool } from "./marmalade-stage";

interface ToolOptionsProps {
  tool: Tool;
  showTransforms: boolean;
  onTransformsChange: (show: boolean) => void;
  drawingColor: string;
  onDrawingColorChange: (color: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
}

const ToolOptions = ({
  tool,
  showTransforms,
  onTransformsChange,
  drawingColor,
  onDrawingColorChange,
  canUndo,
  canRedo,
  undo,
  redo,
}: ToolOptionsProps) => {
  const active = marmaladeTools.find(({ id }) => id === tool) ?? marmaladeTools[0];
  return (
    <WorkbenchToolbar aria-label="Tool options" bordered>
      <active.icon aria-hidden="true" />
      <span>{active.label}</span>
      {tool === "move" && (
        <Toggle pressed={showTransforms} onPressedChange={onTransformsChange} data-size="xs">
          Transform handles
        </Toggle>
      )}
      {isDrawTool(tool) && (
        <ColorEditor label="Drawing color" value={drawingColor} onValueCommit={onDrawingColorChange} />
      )}
      <ToolbarSpacer />
      <WorkbenchIconButton aria-label="Undo" onClick={undo} disabled={!canUndo}>
        <Undo2 aria-hidden="true" />
      </WorkbenchIconButton>
      <WorkbenchIconButton aria-label="Redo" onClick={redo} disabled={!canRedo}>
        <Redo2 aria-hidden="true" />
      </WorkbenchIconButton>
    </WorkbenchToolbar>
  );
};

export const MarmaladeDocumentHeader = ({ title, ...options }: ToolOptionsProps & { title: string }) => (
  <>
    <WorkbenchToolbar bordered>
      <Breadcrumb label="Document path" items={[{ label: title, icon: <Image aria-hidden="true" /> }]} />
    </WorkbenchToolbar>
    <ToolOptions {...options} />
  </>
);
