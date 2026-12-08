import type { CanvasFrame, CanvasMeta, CanvasTheme } from "@pstdio/canvas";
import { CodeEditor, type CodeSourcePosition, configureMonacoWorkers } from "@pstdio/ui-core/code-editor";
import editorWorker from "@pstdio/ui-core/monaco-workers/editor.worker.js?url";
import typescriptWorker from "@pstdio/ui-core/monaco-workers/ts.worker.js?url";
import { createMonacoTheme } from "@pstdio/ui-core/theme";
import { Button } from "@ui-sdk/react/button";
import { useMemo, useState } from "react";
import { Gallery } from "../gallery-frame";
import { resolveGalleryTheme } from "../gallery-theme";

configureMonacoWorkers(
  (label) =>
    new Worker(label === "typescript" || label === "javascript" ? typescriptWorker : editorWorker, { type: "module" }),
);

const source = `type Release = {
  version: string;
  changes: readonly string[];
};

export function releaseNotes({ version, changes }: Release) {
  return [version, ...changes].join("\\n");
}
`;
const TypeScriptExample = ({
  theme,
  readOnly,
  lineNumbers,
}: {
  theme: CanvasTheme;
  readOnly: boolean;
  lineNumbers: boolean;
}) => {
  const [value, setValue] = useState(source);
  const [position, setPosition] = useState<CodeSourcePosition>();
  const editorTheme = useMemo(() => {
    const resolved = resolveGalleryTheme(theme);
    const colors = Object.fromEntries(
      Object.entries(resolved.tokens)
        .filter(([name]) => name.startsWith("colors.vscode."))
        .map(([name, value]) => [name.slice("colors.vscode.".length), value]),
    );
    return createMonacoTheme(resolved.mode, {
      colors: {
        "editor.background": resolved.variables["--ui-background"],
        "editor.foreground": resolved.variables["--ui-foreground"],
        ...colors,
      },
    });
  }, [theme]);
  return (
    <>
      <Button onClick={() => setPosition({ line: 6, column: 17, endColumn: 29 })}>Jump to releaseNotes</Button>
      <CodeEditor
        label="Release notes TypeScript source"
        language="typescript"
        fileName="release-notes.ts"
        position={position}
        value={value}
        onChange={setValue}
        readOnly={readOnly}
        lineNumbers={lineNumbers}
        theme={editorTheme}
      />
    </>
  );
};

export default {
  title: "Recipes/Code editor",
  fullscreen: true,
} satisfies CanvasMeta;

export const TypeScript = {
  name: "TypeScript",
  args: { readOnly: false, lineNumbers: true },
  controls: {
    readOnly: { type: "boolean", label: "Read only" },
    lineNumbers: { type: "boolean", label: "Line numbers" },
  },
  render: ({ readOnly, lineNumbers }, { theme }) => (
    <Gallery canvasTheme={theme} title="Code editor">
      <TypeScriptExample theme={theme} readOnly={readOnly} lineNumbers={lineNumbers} />
    </Gallery>
  ),
} satisfies CanvasFrame;
