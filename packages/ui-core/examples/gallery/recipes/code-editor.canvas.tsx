import type { CanvasFrame, CanvasMeta, CanvasTheme } from "@pstdio/canvas";
import { CodeEditor } from "@pstdio/ui-core/code-editor";
import { createMonacoTheme } from "@pstdio/ui-core/theme";
import { useMemo, useState } from "react";
import { Gallery } from "../gallery-frame";
import { resolveGalleryTheme } from "../gallery-theme";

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
    <CodeEditor
      label="Release notes TypeScript source"
      language="typescript"
      value={value}
      onChange={setValue}
      readOnly={readOnly}
      lineNumbers={lineNumbers}
      theme={editorTheme}
    />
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
