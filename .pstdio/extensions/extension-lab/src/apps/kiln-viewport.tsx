import { chakra, IconButton, Text } from "@chakra-ui/react";
import { useEffect, useRef, useState } from "react";
import { ExampleIcon } from "../icon";
import type { ExampleViewInput } from "../view-context";
import { createKilnScene } from "./kiln-scene";

export const KilnViewport = (props: { input: ExampleViewInput }) => {
  const { input } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<ReturnType<typeof createKilnScene> | null>(null);
  const [grid, setGrid] = useState(true);
  const [wireframe, setWireframe] = useState(false);
  useEffect(() => {
    if (!canvas.current) return;
    const editor = createKilnScene(canvas.current, input.host);
    scene.current = editor;
    return () => {
      editor.dispose();
      scene.current = null;
    };
  }, [input.host]);
  useEffect(() => scene.current?.setGrid(grid), [grid]);
  useEffect(() => scene.current?.setWireframe(wireframe), [wireframe]);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        overflow: "hidden",
        gap: 0,
        backgroundColor: "var(--pstdio-surface-subtle)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "var(--pstdio-space-md, 0.5rem)",
          height: "calc(var(--ui-spacing) * 10)",
          flexShrink: "0",
          paddingInline: "var(--pstdio-space-xl)",
          justifyContent: "space-between",
          borderBottomWidth: "1px",
          borderBottomStyle: "solid",
          borderColor: "var(--pstdio-border-subtle)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "var(--pstdio-space-md)",
            color: "var(--ui-muted-foreground)",
          }}
        >
          <ExampleIcon name="Orbit" size={14} />
          <Text textStyle="paragraph/XS/medium">Perspective</Text>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-xs)" }}>
          <IconButton
            aria-label="Toggle viewport grid"
            aria-pressed={grid}
            size="xs"
            variant={grid ? "subtle" : "ghost"}
            onClick={() => setGrid(!grid)}
          >
            <ExampleIcon name="Grid3x3" />
          </IconButton>
          <IconButton
            aria-label="Toggle wireframe"
            aria-pressed={wireframe}
            size="xs"
            variant={wireframe ? "subtle" : "ghost"}
            onClick={() => setWireframe(!wireframe)}
          >
            <ExampleIcon name="Box" />
          </IconButton>
          <div
            style={{
              height: "calc(var(--ui-spacing) * 4)",
              marginInline: "var(--pstdio-space-md)",
              borderLeftWidth: "1px",
              borderLeftStyle: "solid",
              borderColor: "var(--pstdio-border-subtle)",
            }}
          />
          <IconButton aria-label="Reset view" size="xs" variant="ghost" onClick={() => scene.current?.resetView()}>
            <ExampleIcon name="Scan" />
          </IconButton>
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
