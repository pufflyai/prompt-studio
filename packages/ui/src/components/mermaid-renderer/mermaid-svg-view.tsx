import type { PointerEvent, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { MermaidZoomControls } from "./mermaid-toolbar";
import { createSvgDataUrl } from "./svg-data-url";

interface MermaidSvgViewProps {
  svg: string;
  zoom: number;
  allowPanAtDefaultZoom?: boolean;
  maxHeight?: string;
  minHeight?: string;
  overlayActions?: ReactNode;
  onZoomChange: (zoom: number) => void;
}

export const MermaidSvgView = (props: MermaidSvgViewProps) => {
  const {
    allowPanAtDefaultZoom = false,
    maxHeight = "420px",
    minHeight = "220px",
    overlayActions,
    svg,
    zoom,
    onZoomChange,
  } = props;
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef({ pointerId: -1, x: 0, y: 0 });
  const canPan = allowPanAtDefaultZoom || zoom > 1;

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!canPan) {
      return;
    }

    panStartRef.current = {
      pointerId: event.pointerId,
      x: event.clientX - offset.x,
      y: event.clientY - offset.y,
    };
    setIsPanning(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!canPan || !isPanning || panStartRef.current.pointerId !== event.pointerId) {
      return;
    }

    setOffset({
      x: event.clientX - panStartRef.current.x,
      y: event.clientY - panStartRef.current.y,
    });
  };

  const handlePointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (!canPan || panStartRef.current.pointerId !== event.pointerId) {
      return;
    }

    setIsPanning(false);
    event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const panCursor = isPanning ? "grabbing" : "grab";
  const cursor = canPan ? panCursor : "default";

  useEffect(() => {
    if (canPan) {
      return;
    }

    setOffset({ x: 0, y: 0 });
    setIsPanning(false);
  }, [canPan]);

  return (
    <div
      data-testid="mermaid-diagram-surface"
      className="pstdio-mermaid-surface"
      style={{ minHeight, maxHeight, cursor, touchAction: canPan ? "none" : "auto" }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        setIsPanning(false);
      }}
    >
      <div
        data-testid="mermaid-diagram-transform"
        data-pan-enabled={canPan ? "true" : "false"}
        className="pstdio-mermaid-transform"
        style={{ maxHeight, transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${zoom})`, cursor }}
      >
        <img alt="Mermaid diagram" draggable={false} src={createSvgDataUrl(svg)} style={{ maxHeight }} />
      </div>
      {overlayActions}
      <MermaidZoomControls zoom={zoom} onZoomChange={onZoomChange} />
    </div>
  );
};
