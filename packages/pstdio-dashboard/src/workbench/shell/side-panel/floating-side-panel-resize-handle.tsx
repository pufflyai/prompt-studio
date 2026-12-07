import type { FloatingPanelResizeAnchor, FloatingPanelResizeCorner } from "./floating-side-panel-geometry";
import type { useFloatingSidePanel } from "./use-floating-side-panel";

interface FloatingSidePanelResizeHandleProps extends Pick<ReturnType<typeof useFloatingSidePanel>, "resizeProps"> {
  alignment: FloatingPanelResizeAnchor;
}

const corners: readonly FloatingPanelResizeCorner[] = ["nw", "ne"];
export const FloatingSidePanelResizeHandle = (props: FloatingSidePanelResizeHandleProps) => (
  <>
    {corners
      .filter(
        (corner) =>
          props.alignment === "center" || (corner === "nw" ? props.alignment === "right" : props.alignment === "left"),
      )
      .map((corner) => (
        <button
          type="button"
          key={corner}
          aria-label={`Resize Side Panel from top ${corner === "nw" ? "left" : "right"}`}
          data-resize-direction={corner}
          className="workbench-floating-resize"
          {...props.resizeProps(corner)}
        />
      ))}
  </>
);
