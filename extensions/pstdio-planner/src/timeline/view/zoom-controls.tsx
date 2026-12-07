// Offer unscaled canvas zoom controls, including a reset to the current maximum size.

import { Tooltip } from "@pstdio/ui";
import { Button } from "@ui-sdk/react/button";
import { Minus, Plus } from "lucide-react";
import { maximumZoom, minimumZoom } from "./canvas-zoom";
import "./planner-timeline.css";

export function ZoomControls(props: { zoom: number; onChange: (value: number) => void }) {
  const { zoom, onChange } = props;
  return (
    <fieldset aria-label="Timeline zoom" className="planner-timeline-zoom">
      <Tooltip content="Zoom out">
        <Button
          data-size="xs"
          data-variant="ghost"
          aria-label="Zoom out"
          disabled={zoom <= minimumZoom}
          onClick={() => onChange(zoom - 0.1)}
        >
          <Minus size={14} />
        </Button>
      </Tooltip>
      <Tooltip content="Reset to 100%">
        <Button
          data-size="xs"
          data-variant="ghost"
          aria-label={`Reset zoom to 100%, current zoom ${Math.round(zoom * 100)}%`}
          onClick={() => onChange(1)}
        >
          {Math.round(zoom * 100)}%
        </Button>
      </Tooltip>
      <Tooltip content="Zoom in">
        <Button
          data-size="xs"
          data-variant="ghost"
          aria-label="Zoom in"
          disabled={zoom >= maximumZoom}
          onClick={() => onChange(zoom + 0.1)}
        >
          <Plus size={14} />
        </Button>
      </Tooltip>
    </fieldset>
  );
}
