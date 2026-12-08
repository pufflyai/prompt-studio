/** @jsxImportSource @emotion/react */
import type { TreeItemData } from "@ui-sdk/react/tree";
import { FileText, Folder, FolderInput } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { type NavigationItem, NavigationTree } from "../navigation/navigation-tree";
import { ancestorDirectories, fileName, isWithinPath, parentDirectory } from "./file-path";

interface MovableFileTreeProps {
  items: readonly TreeItemData[];
  paths: readonly string[];
  directories: readonly string[];
  label: string;
  selected: string | null;
  expanded: string[];
  onExpandedChange: (expanded: string[]) => void;
  onSelect: (path: string) => void;
  onMove: (path: string, destination: string) => void;
  fileStatus?: (path: string) => ReactNode;
}

export const MovableFileTree = ({
  paths,
  directories,
  items,
  label,
  selected,
  expanded,
  onExpandedChange,
  onSelect,
  onMove,
  fileStatus,
}: MovableFileTreeProps) => {
  const root = useRef<HTMLDivElement>(null);
  const focusPath = useRef<string>(null);
  const files = new Set(paths);
  const folders = new Set([...directories, ...[...paths, ...directories].flatMap(ancestorDirectories)]);
  const destinationFor = (path: string, folder: string) => {
    const destination = [folder, fileName(path)].filter(Boolean).join("/");
    if (folder && isWithinPath(folder, path)) return;
    if (!files.has(path) && !folders.has(path)) return;
    if (files.has(destination) || folders.has(destination)) return;
    return destination;
  };

  useLayoutEffect(() => {
    const path = focusPath.current;
    if (!path) return;
    const target = root.current?.querySelector<HTMLElement>(`[data-navigation-value="${CSS.escape(path)}"]`);
    if (target) {
      focusPath.current = null;
      target.focus({ preventScroll: true });
    }
  });

  const move = (path: string, destination: string) => {
    focusPath.current = destination;
    onMove(path, destination);
  };
  const dragTarget = (path: string, { x, y }: { x: number; y: number }) => {
    const host = root.current;
    const hit = host?.ownerDocument.elementFromPoint(x, y);
    if (!hit || !host?.contains(hit)) return;
    const id = hit.closest<HTMLElement>("[data-navigation-value]")?.dataset.navigationValue;
    const folder = id && folders.has(id) ? id : parentDirectory(id ?? "");
    const destination = destinationFor(path, folder);
    if (!destination) return;
    const target = folder
      ? host.querySelector<HTMLElement>(`[data-navigation-value="${CSS.escape(folder)}"]`)
      : host.querySelector<HTMLElement>('[role="tree"]');
    if (!target) return;
    return { target, placement: "inside" as const, commit: () => move(path, destination) };
  };

  const navigationItem = (node: TreeItemData): NavigationItem => ({
    value: node.value,
    label: node.label,
    icon: node.children ? <Folder aria-hidden="true" /> : <FileText aria-hidden="true" />,
    trailing: node.children ? undefined : fileStatus?.(node.value),
    children: node.children?.map(navigationItem),
    actions: ["", ...[...folders].sort()].flatMap((folder) => {
      const destination = destinationFor(node.value, folder);
      return destination
        ? [
            {
              label: folder ? `Move to folder ${folder}` : "Move to Files root",
              icon: FolderInput,
              run: () => move(node.value, destination),
            },
          ]
        : [];
    }),
  });
  return (
    <div
      ref={root}
      css={{
        blockSize: "100%",
        '& > [role="tree"][data-navigation-drop="inside"]': {
          boxShadow: "inset 0 0 0 var(--pstdio-focus-width) var(--pstdio-drop)",
        },
      }}
    >
      <NavigationTree
        label={label}
        items={items.map(navigationItem)}
        value={selected}
        expanded={expanded}
        onExpandedChange={onExpandedChange}
        onSelect={(path) => {
          if (files.has(path)) onSelect(path);
        }}
        resolveDropItem={dragTarget}
        flat
      />
    </div>
  );
};
