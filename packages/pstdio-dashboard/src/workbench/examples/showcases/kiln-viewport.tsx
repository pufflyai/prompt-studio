import { chakra } from "@chakra-ui/react";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useEffect, useRef, useState } from "react";
import type { WorkbenchPanelRenderInput } from "../../model";
import { WorkbenchIcon } from "../../shell/shared/icon";
import { createKilnScene } from "./kiln-scene";

export const KilnViewport = (props: { input: WorkbenchPanelRenderInput }) => {
  const { input } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<ReturnType<typeof createKilnScene> | null>(null);
  const [grid, setGrid] = useState(true);
  const [wireframe, setWireframe] = useState(false);
  useEffect(() => {
    if (!canvas.current) return;
    const editor = createKilnScene(canvas.current, input.workbench);
    scene.current = editor;
    return () => {
      editor.dispose();
      scene.current = null;
    };
  }, [input.workbench]);
  useEffect(() => scene.current?.setGrid(grid), [grid]);
  useEffect(() => scene.current?.setWireframe(wireframe), [wireframe]);

  return (
    <div
      className="dashboard-stack"
      style={{ gap: 0, height: "100%", overflow: "hidden", backgroundColor: "var(--pstdio-surface-subtle)" }}
    >
      <div
        className="dashboard-row"
        style={{
          gap: "var(--ui-spacing)",
          height: "calc(var(--ui-spacing) * 10)",
          flexShrink: "0",
          paddingInline: "var(--pstdio-space-xl)",
          justifyContent: "space-between",
          borderBottomWidth: "1px",
          borderBottomStyle: "solid",
          borderColor: "var(--pstdio-border-subtle)",
        }}
      >
        <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)", color: "var(--ui-muted-foreground)" }}>
          <WorkbenchIcon name="Orbit" size={14} />
          <p className="dashboard-text-caption" style={{ fontWeight: 500 }}>
            Perspective
          </p>
        </div>
        <div className="dashboard-row" style={{ gap: "var(--pstdio-space-xs)" }}>
          <SdkButton
            aria-label="Toggle viewport grid"
            aria-pressed={grid}
            data-size="xs"
            data-variant={grid ? "subtle" : "ghost"}
            onClick={() => setGrid(!grid)}
            data-dashboard-icon-button=""
          >
            <WorkbenchIcon name="Grid3X3" />
          </SdkButton>
          <SdkButton
            aria-label="Toggle wireframe"
            aria-pressed={wireframe}
            data-size="xs"
            data-variant={wireframe ? "subtle" : "ghost"}
            onClick={() => setWireframe(!wireframe)}
            data-dashboard-icon-button=""
          >
            <WorkbenchIcon name="Box" />
          </SdkButton>
          <div
            style={{
              height: "calc(var(--ui-spacing) * 4)",
              marginInline: "var(--pstdio-space-md)",
              borderLeftWidth: "1px",
              borderLeftStyle: "solid",
              borderColor: "var(--pstdio-border-subtle)",
            }}
          />
          <SdkButton
            aria-label="Reset view"
            data-size="xs"
            data-variant="ghost"
            onClick={() => scene.current?.resetView()}
          >
            <WorkbenchIcon name="Scan" />
          </SdkButton>
        </div>
      </div>
      <div style={{ position: "relative", flex: "1", minHeight: 0 }}>
        <chakra.canvas
          ref={canvas}
          display="block"
          w="full"
          h="full"
          tabIndex={0}
          aria-label="3D scene. Drag to orbit, scroll to zoom. Select objects here or in the scene collection."
        />
      </div>
    </div>
  );
};
