import { Button } from "@ui-sdk/react/button";
import { Maximize2, Minus, Pencil, Plus } from "lucide-react";
import { Tooltip } from "@/components/primitives/tooltip";
import { MERMAID_MAX_ZOOM, MERMAID_MIN_ZOOM, zoomIn, zoomOut } from "./mermaid-zoom";

interface MermaidInlineToolbarProps {
  isEditable: boolean;
  onRequestEdit?: () => void;
  onOpenFullscreen: () => void;
}

interface MermaidZoomControlsProps {
  zoom: number;
  onZoomChange: (zoom: number) => void;
}

export const MermaidInlineToolbar = (props: MermaidInlineToolbarProps) => {
  const { isEditable, onRequestEdit, onOpenFullscreen } = props;

  return (
    <div
      data-testid="mermaid-inline-toolbar"
      className="pstdio-mermaid-inline-toolbar"
      onPointerDown={(event) => event.stopPropagation()}
    >
      {isEditable && onRequestEdit ? (
        <Tooltip content="Edit source">
          <Button aria-label="Edit" data-size="xs" data-variant="secondary" data-icon="true" onClick={onRequestEdit}>
            <Pencil size={14} aria-hidden />
          </Button>
        </Tooltip>
      ) : null}
      <Tooltip content="Open diagram">
        <Button
          aria-label="Open diagram"
          data-size="xs"
          data-variant="secondary"
          data-icon="true"
          onClick={onOpenFullscreen}
        >
          <Maximize2 size={14} aria-hidden />
        </Button>
      </Tooltip>
    </div>
  );
};

export const MermaidZoomControls = (props: MermaidZoomControlsProps) => {
  const { zoom, onZoomChange } = props;

  return (
    <div
      data-testid="mermaid-zoom-controls"
      className="pstdio-mermaid-zoom-controls"
      onPointerDown={(event) => event.stopPropagation()}
    >
      <Tooltip content="Zoom in">
        <Button
          aria-label="Zoom in"
          data-size="xs"
          data-variant="secondary"
          data-icon="true"
          onClick={() => onZoomChange(zoomIn(zoom))}
          disabled={zoom >= MERMAID_MAX_ZOOM}
        >
          <Plus size={14} aria-hidden />
        </Button>
      </Tooltip>
      <Tooltip content="Zoom out">
        <Button
          aria-label="Zoom out"
          data-size="xs"
          data-variant="secondary"
          data-icon="true"
          onClick={() => onZoomChange(zoomOut(zoom))}
          disabled={zoom <= MERMAID_MIN_ZOOM}
        >
          <Minus size={14} aria-hidden />
        </Button>
      </Tooltip>
    </div>
  );
};
