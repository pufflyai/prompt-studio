import { editor as monaco } from "monaco-editor/esm/vs/editor/editor.api.js";
import "monaco-editor/esm/vs/language/typescript/monaco.contribution.js";
import "monaco-editor/esm/vs/language/json/monaco.contribution.js";
import "monaco-editor/esm/vs/language/css/monaco.contribution.js";
import "monaco-editor/esm/vs/language/html/monaco.contribution.js";
import "monaco-editor/esm/vs/basic-languages/typescript/typescript.contribution.js";
import "monaco-editor/esm/vs/basic-languages/css/css.contribution.js";
import "monaco-editor/esm/vs/basic-languages/html/html.contribution.js";
import "monaco-editor/esm/vs/basic-languages/markdown/markdown.contribution.js";
import "monaco-editor/esm/vs/basic-languages/python/python.contribution.js";
import "monaco-editor/esm/vs/basic-languages/shell/shell.contribution.js";
import "monaco-editor/esm/vs/basic-languages/javascript/javascript.contribution.js";
import "monaco-editor/esm/vs/editor/browser/coreCommands.js";
import "monaco-editor/esm/vs/editor/contrib/find/browser/findController.js";
import "monaco-editor/esm/vs/editor/contrib/suggest/browser/suggestController.js";
import { useLayoutEffect, useRef } from "react";
import type { CodeEditorProps } from "../../code-editor";

export default function MonacoSurface({
  label,
  language,
  value,
  onChange,
  theme,
  readOnly = false,
  lineNumbers = true,
}: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const instance = useRef<monaco.IStandaloneCodeEditor>(null);
  const notify = useRef(onChange);
  useLayoutEffect(() => {
    notify.current = onChange;
  }, [onChange]);

  useLayoutEffect(() => {
    if (!host.current) return;
    const editor = monaco.create(host.current, {
      automaticLayout: true,
      // Keep native text entry recognizable to the hosting workbench’s keyboard shortcuts.
      editContext: false,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      fontFamily: getComputedStyle(host.current).fontFamily,
      tabSize: 2,
      fixedOverflowWidgets: true,
    });
    instance.current = editor;
    return () => {
      instance.current = null;
      editor.dispose();
    };
  }, []);

  useLayoutEffect(() => {
    const model = instance.current?.getModel();
    if (model) monaco.setModelLanguage(model, language);
  }, [language]);

  useLayoutEffect(() => {
    const editor = instance.current;
    if (!editor) return;
    if (editor.getValue() !== value) editor.setValue(value);
    const listener = editor.onDidChangeModelContent(() => notify.current(editor.getValue()));
    return () => listener.dispose();
  }, [value]);

  useLayoutEffect(() => {
    instance.current?.updateOptions({ ariaLabel: label, readOnly, lineNumbers: lineNumbers ? "on" : "off" });
  }, [label, readOnly, lineNumbers]);
  useLayoutEffect(() => {
    if (theme) {
      monaco.defineTheme("pstdio-code", theme);
      monaco.setTheme("pstdio-code");
    }
  }, [theme]);
  return <div ref={host} className="pstdio-code-editor" />;
}
