import { Button } from "@ui-sdk/react/button";
import { Minus, Plus } from "lucide-react";
import { Tooltip } from "../primitives/tooltip";

interface CanvasZoomControlsProps {
  zoom: number;
  minZoom: number;
  maxZoom: number;
  resetZoom: number;
  onChange: (zoom: number) => void;
  onStep: (delta: number) => void;
}
export const CanvasZoomControls = (props: CanvasZoomControlsProps) => {
  const { zoom, minZoom, maxZoom, resetZoom, onChange, onStep } = props;
  const resetPercent = Math.round(resetZoom * 100);
  return (
    <fieldset aria-label="Canvas zoom" className="pstdio-canvas-zoom" data-canvas-control>
      <Tooltip content="Zoom out">
        <Button
          data-size="xs"
          data-variant="ghost"
          aria-label="Zoom out"
          disabled={zoom <= minZoom}
          onClick={() => onStep(-0.1)}
        >
          <Minus />
        </Button>
      </Tooltip>
      <Tooltip content={`Reset to ${resetPercent}%`}>
        <Button
          data-size="xs"
          data-variant="ghost"
          aria-label={`Reset zoom to ${resetPercent}%, current zoom ${Math.round(zoom * 100)}%`}
          onClick={() => onChange(resetZoom)}
        >
          {Math.round(zoom * 100)}%
        </Button>
      </Tooltip>
      <Tooltip content="Zoom in">
        <Button
          data-size="xs"
          data-variant="ghost"
          aria-label="Zoom in"
          disabled={zoom >= maxZoom}
          onClick={() => onStep(0.1)}
        >
          <Plus />
        </Button>
      </Tooltip>
    </fieldset>
  );
};
