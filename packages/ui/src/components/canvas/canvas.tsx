import { useImperativeHandle, useLayoutEffect, useRef } from "react";
import type { CanvasProps } from "./canvas.types";
import { defaultCanvasZoomLimits } from "./canvas-geometry";
import { createCanvasInteractions } from "./canvas-interactions";
import { CanvasZoomControls } from "./canvas-zoom-controls";
import { useCanvasNavigation } from "./use-canvas-navigation";
import "./canvas.css";

export const Canvas = (props: CanvasProps) => {
  const {
    ref,
    children,
    onPan,
    onZoom,
    onNavigationEnd,
    onFit,
    onReset,
    variant = "plain",
    className,
    style,
    h,
    minH,
    minW,
    flex,
    position,
    overflow,
    cursor,
    overscrollBehaviorX,
    zoom,
    minZoom = defaultCanvasZoomLimits.minZoom,
    maxZoom = defaultCanvasZoomLimits.maxZoom,
    "aria-label": label = "Canvas",
    ...rest
  } = props;
  const viewport = useRef<HTMLDivElement>(null);
  const { navigation, zoomTo, zoomBy, resetZoom } = useCanvasNavigation(props, viewport);
  const interactions = useRef<ReturnType<typeof createCanvasInteractions> | undefined>(undefined);
  useImperativeHandle(ref, () => viewport.current!, []);
  useLayoutEffect(() => {
    const controller = createCanvasInteractions(viewport.current!, () => navigation.current);
    interactions.current = controller;
    return () => {
      controller.dispose();
      interactions.current = undefined;
    };
  }, [navigation]);
  return (
    <div
      data-canvas-frame
      className={className ? `pstdio-canvas-frame ${className}` : "pstdio-canvas-frame"}
      style={{
        height: h === "full" ? "100%" : h,
        minHeight: minH,
        minWidth: minW,
        flex,
        position,
        overflow,
        cursor,
        overscrollBehaviorX,
        ...style,
      }}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: The public viewport ref is an HTMLDivElement. */}
      <div
        ref={viewport}
        className="pstdio-canvas"
        data-canvas-variant={variant}
        role="region"
        aria-label={label}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: The viewport receives pan, fit, and zoom keyboard shortcuts.
        tabIndex={0}
        {...rest}
        data-canvas-viewport
        onPointerDownCapture={(event) => interactions.current?.pointerDown(event)}
        onPointerMoveCapture={(event) => interactions.current?.pointerMove(event)}
        onPointerUpCapture={(event) => interactions.current?.pointerEnd(event)}
        onPointerCancelCapture={(event) => interactions.current?.pointerEnd(event)}
        onLostPointerCapture={(event) => interactions.current?.pointerLost(event)}
        onClickCapture={(event) => interactions.current?.click(event)}
        onAuxClickCapture={(event) => interactions.current?.click(event)}
      >
        <div data-canvas-background />
        {children}
      </div>
      <CanvasZoomControls
        zoom={zoom}
        minZoom={minZoom}
        maxZoom={maxZoom}
        resetZoom={resetZoom}
        onChange={zoomTo}
        onStep={zoomBy}
      />
    </div>
  );
};
