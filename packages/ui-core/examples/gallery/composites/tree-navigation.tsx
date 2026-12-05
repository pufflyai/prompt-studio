/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { Tree, TreeGroup, TreeItem, TreeItemIndicator, TreeItemLabel, TreeRowMenu } from "@pstdio/ui-core/components";
import { ChevronDown, FileText, Folder, FolderOpen, Info, Settings } from "lucide-react";
import { useState } from "react";
import { GalleryGrid, muted, Sample } from "../layout";
import { NamedTreeGroups } from "./named-tree-groups";
import { NestedTreeExample } from "./nested-tree-example";
import { NotesTree } from "./notes-tree";
import { ReorderableTree } from "./reorderable-tree";

type FileNode = {
  value: string;
  label: string;
  format?: string;
  disabled?: boolean;
  path?: string;
  children?: FileNode[];
};

const files: FileNode[] = [
  {
    value: "workspace",
    label: "Workspace",
    children: [
      {
        value: "src",
        label: "src",
        children: [
          {
            value: "src-components",
            label: "components",
            children: [
              { value: "sidenav", label: "sidenav.tsx", format: "tsx", path: "src/components/sidenav.tsx" },
              { value: "tree-list", label: "tree-list.tsx", format: "tsx", path: "src/components/tree-list.tsx" },
            ],
          },
          { value: "theme", label: "theme.ts", format: "ts", path: "src/theme.ts" },
        ],
      },
      { value: "package", label: "package.json", format: "json", path: "package.json" },
      { value: "environment", label: ".env.local", format: "Ignored", disabled: true },
    ],
  },
  {
    value: "references",
    label: "References",
    children: [
      { value: "readme", label: "README.md", format: "md", path: "README.md" },
      { value: "guidelines", label: "Design guidelines.md", format: "md", path: "Design guidelines.md" },
    ],
  },
];

const formatLabel = css({
  marginInlineStart: "auto",
  paddingInline: "var(--pstdio-space-sm)",
  borderRadius: "var(--ui-radius)",
  backgroundColor: "var(--pstdio-surface-subtle)",
  color: "var(--ui-muted-foreground)",
  fontSize: "var(--pstdio-font-caption)",
  lineHeight: "var(--pstdio-icon-size)",
});

const FileRows = ({
  items,
  root,
  onOpen,
  onDetails,
}: {
  items: FileNode[];
  root?: boolean;
  onOpen: (value: string) => void;
  onDetails: (path: string) => void;
}) =>
  items.map(({ value, label, format, children, disabled, path }) => {
    const LeafIcon = value === "theme" ? Settings : FileText;
    const Icon = children ? Folder : LeafIcon;
    const contents = (
      <TreeItemLabel>
        {children && (
          <TreeItemIndicator>
            <ChevronDown data-pstdio-icon="base" aria-hidden="true" />
          </TreeItemIndicator>
        )}
        {!root && <Icon data-pstdio-icon="base" aria-hidden="true" />}
        <span css={root && { fontWeight: "var(--pstdio-font-medium)" }}>{label}</span>
        {format && (
          <span css={formatLabel} aria-hidden="true">
            {format}
          </span>
        )}
      </TreeItemLabel>
    );

    if (path && !disabled) {
      return (
        <TreeRowMenu
          key={value}
          render={<TreeItem value={value} aria-label={label} aria-keyshortcuts="Shift+F10 ContextMenu" />}
          actions={[
            { label: "Open file", icon: FolderOpen, run: () => onOpen(value) },
            { label: "Show file path", icon: Info, run: () => onDetails(path) },
          ]}
        >
          {contents}
        </TreeRowMenu>
      );
    }
    return (
      <TreeItem
        key={value}
        value={value}
        disabled={disabled}
        aria-description={disabled ? "Ignored by Git" : undefined}
      >
        {contents}
        {children && (
          <TreeGroup>
            <FileRows items={children} onOpen={onOpen} onDetails={onDetails} />
          </TreeGroup>
        )}
      </TreeItem>
    );
  });

const WorkspaceTree = () => {
  const [value, setValue] = useState<string | null>("tree-list");
  const [details, setDetails] = useState("");
  return (
    <>
      <Tree
        aria-label="Workspace files"
        className="pstdio-tree"
        items={files}
        defaultExpanded={["workspace", "src", "src-components", "references"]}
        value={value}
        onValueChange={(next) => {
          setValue(next);
          setDetails("");
        }}
        expandOnPress={false}
      >
        <FileRows
          items={files}
          root
          onOpen={(id) => {
            setValue(id);
            setDetails("");
          }}
          onDetails={setDetails}
        />
      </Tree>
      {details && (
        <p role="status" css={[muted, { overflowWrap: "anywhere" }]}>
          {details}
        </p>
      )}
    </>
  );
};

export const TreeNavigationExamples = () => (
  <GalleryGrid>
    <Sample title="Grouped files">
      <WorkspaceTree />
    </Sample>
    <Sample title="Named groups">
      <NamedTreeGroups />
    </Sample>
    <Sample title="Reorderable pages">
      <ReorderableTree />
    </Sample>
    <Sample title="Create notes">
      <NotesTree />
    </Sample>
    <Sample title="Nested navigation">
      <NestedTreeExample />
    </Sample>
  </GalleryGrid>
);
