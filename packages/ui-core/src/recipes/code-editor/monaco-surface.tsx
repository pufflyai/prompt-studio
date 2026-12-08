import { editor as monaco, Uri } from "monaco-editor/esm/vs/editor/editor.api.js";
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
import { useEffectEvent, useId, useLayoutEffect, useRef } from "react";
import type { CodeEditorProps, CodeSourcePosition } from "../../code-editor";

const revealSource = (editor: monaco.IStandaloneCodeEditor, position: CodeSourcePosition) => {
  const model = editor.getModel();
  if (!model) return;
  const range = model.validateRange({
    startLineNumber: position.line,
    startColumn: position.column ?? 1,
    endLineNumber: position.endLine ?? position.line,
    endColumn: position.endColumn ?? (position.endLine === undefined ? (position.column ?? 1) : 1),
  });
  editor.setSelection(range);
  editor.revealRangeInCenterIfOutsideViewport(range);
};

export default function MonacoSurface({
  label,
  language,
  fileName,
  position,
  value,
  onChange,
  theme,
  readOnly = false,
  lineNumbers = true,
}: CodeEditorProps) {
  const id = useId();
  const host = useRef<HTMLDivElement>(null);
  const instance = useRef<monaco.IStandaloneCodeEditor>(null);
  const notify = useRef(onChange);
  const syncing = useRef(false);
  useLayoutEffect(() => {
    notify.current = onChange;
  }, [onChange]);

  const readInitialModel = useEffectEvent(() => ({ value, language, position, label, readOnly, lineNumbers }));
  useLayoutEffect(() => {
    if (!host.current) return;
    const initial = readInitialModel();
    const uri = fileName && Uri.from({ scheme: "inmemory", path: `/${id}/${fileName}` });
    const model = monaco.createModel(initial.value, initial.language, uri || undefined);
    const editor = monaco.create(host.current, {
      model,
      ariaLabel: initial.label,
      readOnly: initial.readOnly,
      lineNumbers: initial.lineNumbers ? "on" : "off",
      automaticLayout: true,
      // Let the workbench recognize native text entry when it handles shortcuts.
      editContext: false,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      fontFamily: getComputedStyle(host.current).fontFamily,
      tabSize: 2,
      fixedOverflowWidgets: true,
    });
    instance.current = editor;
    if (initial.position) revealSource(editor, initial.position);
    const listener = editor.onDidChangeModelContent(() => {
      if (!syncing.current) notify.current(editor.getValue());
    });
    return () => {
      instance.current = null;
      listener.dispose();
      editor.dispose();
      model.dispose();
    };
  }, [fileName, id]);

  useLayoutEffect(() => {
    const model = instance.current?.getModel();
    if (model) monaco.setModelLanguage(model, language);
  }, [language]);

  useLayoutEffect(() => {
    const editor = instance.current;
    if (!editor || editor.getValue() === value) return;
    syncing.current = true;
    try {
      editor.setValue(value);
    } finally {
      syncing.current = false;
    }
  }, [value]);

  useLayoutEffect(() => {
    if (position && instance.current) revealSource(instance.current, position);
  }, [position]);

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
