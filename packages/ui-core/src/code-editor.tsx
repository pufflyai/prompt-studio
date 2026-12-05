import { lazy, Suspense } from "react";
import type { MonacoThemeData } from "./theme";

export interface CodeEditorProps {
  label: string;
  language: string;
  value: string;
  onChange: (value: string) => void;
  theme?: MonacoThemeData;
  readOnly?: boolean;
  lineNumbers?: boolean;
}

const MonacoSurface = lazy(() => import("./recipes/code-editor/monaco-surface"));

export const CodeEditor = (props: CodeEditorProps) => (
  <Suspense
    fallback={
      <div className="pstdio-code-editor" role="status">
        Loading editor…
      </div>
    }
  >
    <MonacoSurface {...props} />
  </Suspense>
);
