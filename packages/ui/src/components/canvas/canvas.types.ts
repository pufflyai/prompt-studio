import type { CSSProperties, HTMLAttributes, Ref } from "react";

export interface CanvasPoint {
  x: number;
  y: number;
}
export interface CanvasCamera extends CanvasPoint {
  zoom: number;
}
export interface CanvasZoomChange {
  factor: number;
  anchor: CanvasPoint;
  /** Pinch movement can move the anchor while changing scale. */
  targetAnchor?: CanvasPoint;
}
export interface CanvasZoomLimits {
  minZoom: number;
  maxZoom: number;
}
export interface CanvasNavigation {
  /** Screen-pixel movement of the content. Native scroll callers negate these deltas. */
  onPan: (delta: CanvasPoint) => void;
  onZoom: (change: CanvasZoomChange) => void;
  /** Commit after a pointer gesture or an idle wheel/keyboard burst. Also flushes on unmount. */
  onNavigationEnd?: () => void;
  onFit?: () => void;
  onReset?: () => void;
}
type OwnedHandlers =
  | "onPointerDownCapture"
  | "onPointerMoveCapture"
  | "onPointerUpCapture"
  | "onPointerCancelCapture"
  | "onLostPointerCapture"
  | "onClickCapture"
  | "onAuxClickCapture";
export interface CanvasProps
  extends Omit<HTMLAttributes<HTMLDivElement>, OwnedHandlers | keyof CanvasNavigation>,
    CanvasNavigation {
  ref?: Ref<HTMLDivElement>;
  variant?: "plain" | "pan";
  /** Frame dimensions. Native styles can also set these through `style`. */
  h?: CSSProperties["height"] | "full";
  minH?: CSSProperties["minHeight"];
  minW?: CSSProperties["minWidth"];
  flex?: CSSProperties["flex"];
  position?: CSSProperties["position"];
  overflow?: CSSProperties["overflow"];
  cursor?: CSSProperties["cursor"];
  overscrollBehaviorX?: CSSProperties["overscrollBehaviorX"];
  /** Positive, finite controlled scale. Update this when onZoom changes the caller's camera. */
  zoom: number;
  /** Positive lower scale bound. Defaults to 0.25 (25%). */
  minZoom?: number;
  /** Upper scale bound, at least minZoom. Defaults to 1 (100%). */
  maxZoom?: number;
}
