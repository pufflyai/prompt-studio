import { lazy, Suspense } from "react";
import type { MonacoThemeData } from "./theme";

export interface CodeSourcePosition {
  line: number;
  column?: number;
  endLine?: number;
  endColumn?: number;
}

export interface CodeEditorProps {
  label: string;
  language: string;
  fileName?: string;
  position?: CodeSourcePosition;
  value: string;
  onChange: (value: string) => void;
  theme?: MonacoThemeData;
  readOnly?: boolean;
  lineNumbers?: boolean;
}

export const preloadCodeEditor = () => import("./recipes/code-editor/monaco-surface");
const MonacoSurface = lazy(preloadCodeEditor);

export const configureMonacoWorkers = (getWorker: (label: string) => Worker) => {
  const host = globalThis as typeof globalThis & {
    MonacoEnvironment?: { getWorker?: (id: string, label: string) => Worker | Promise<Worker> };
  };
  host.MonacoEnvironment = { ...host.MonacoEnvironment, getWorker: (_id, label) => getWorker(label) };
};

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
