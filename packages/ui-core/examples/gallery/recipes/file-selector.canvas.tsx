import type { CanvasFrame, CanvasMeta, CanvasTheme } from "@pstdio/canvas";
import { FileSelector } from "@pstdio/ui-core/components";
import { useState } from "react";
import { fixtureFiles } from "../chat-transcript";
import { Gallery } from "../gallery-frame";

const Example = ({ theme }: { theme: CanvasTheme }) => {
  const [paths, setPaths] = useState([fixtureFiles[0]]);
  const [files, setFiles] = useState<File[]>([]);
  return (
    <Gallery canvasTheme={theme} title="Attachments">
      <FileSelector
        label="Attach a file"
        compact
        local={{ value: files, onChange: setFiles, multiple: true }}
        workspace={{ paths: [...fixtureFiles, "configuration/theme.ts"], value: paths, onChange: setPaths }}
      />
    </Gallery>
  );
};
export default { title: "Recipes/File selector" } satisfies CanvasMeta;
export const Attachments = { render: (_args, { theme }) => <Example theme={theme} /> } satisfies CanvasFrame;
