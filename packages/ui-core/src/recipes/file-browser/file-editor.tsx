/** @jsxImportSource @emotion/react */

import { FileText, Folder } from "lucide-react";
import { useState } from "react";
import { CodeEditor } from "../../code-editor";
import { Breadcrumb } from "../../components/breadcrumb";
import { EmptyState } from "../../components/feedback";
import type { MonacoThemeData } from "../../theme";
import { WorkbenchToolbar } from "../workbench/surfaces";
import type { FileBrowserEntry } from "./file-entry";
import { FileBrowserLayout, FileBrowserTree } from "./file-tree";

interface FileEditorProps {
  files: readonly FileBrowserEntry[];
  directories?: readonly string[];
  selected: string;
  onSelect: (path: string) => void;
  onEdit: (path: string, text: string) => void;
  onMove?: (path: string, destination: string) => void;
  theme: MonacoThemeData;
}

export const FileEditor = ({ files, directories, selected, onSelect, onEdit, onMove, theme }: FileEditorProps) => {
  const [query, setQuery] = useState("");
  const available = files.filter(({ text }) => text !== undefined);
  const file = available.find(({ path }) => path === selected);
  const parts = file?.path.split("/") ?? [];
  return (
    <FileBrowserLayout
      label="file browser"
      side="left"
      browser={
        <FileBrowserTree
          paths={available.map(({ path }) => path)}
          directories={directories}
          label="Files"
          searchLabel="Search files"
          query={query}
          onQueryChange={setQuery}
          selected={selected}
          onSelect={onSelect}
          onMove={onMove}
        />
      }
    >
      {file?.text === undefined ? (
        <EmptyState>Select a file</EmptyState>
      ) : (
        <section
          aria-label="File editor"
          css={{
            display: "grid",
            gridTemplateRows: "auto minmax(0, 1fr)",
            blockSize: "100%",
            "& > .pstdio-code-editor": { blockSize: "100%", border: 0 },
          }}
        >
          <WorkbenchToolbar bordered>
            <Breadcrumb
              label="File path"
              items={parts.map((label, index) => ({
                label,
                icon: index === parts.length - 1 ? <FileText aria-hidden="true" /> : <Folder aria-hidden="true" />,
              }))}
            />
          </WorkbenchToolbar>
          <CodeEditor
            key={file.id ?? file.path}
            label={`Edit ${file.path}`}
            language={file.language ?? "plaintext"}
            value={file.text}
            onChange={(text) => onEdit(file.path, text)}
            theme={theme}
          />
        </section>
      )}
    </FileBrowserLayout>
  );
};
