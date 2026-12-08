import { Box } from "@chakra-ui/react";
import { useState } from "react";
import type { CanvasDefinition } from "../canvas-model";
import { createCanvasRuntime } from "../controller/runtime";
import { readLayout } from "../layout";
import { documentationFixture, interactionFixture, populatedFixture } from "./canvas-fixtures";
import { CanvasStage } from "./canvas-stage";

interface ExampleProps {
  canvas: CanvasDefinition;
  zoom?: number;
}
const Example = (props: ExampleProps) => {
  const { canvas, zoom = 1 } = props;
  const [runtime] = useState(() =>
    createCanvasRuntime(canvas, readLayout({ version: 1, camera: { x: 24, y: 24, zoom } }, canvas.items), () => {}),
  );
  return (
    <Box w="full" h="full" minH="0">
      <CanvasStage canvas={canvas} runtime={runtime} />
    </Box>
  );
};
export default { title: "Extensions/UI Canvas/Workspace", fullscreen: true };
export const Interactive = () => <Example canvas={interactionFixture} />;
export const Populated = () => <Example canvas={populatedFixture} zoom={0.3} />;
export const IntrinsicDocumentation = () => <Example canvas={documentationFixture} zoom={0.2} />;
