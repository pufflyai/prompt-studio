/** @jsxImportSource @emotion/react */
import type { TreeItemData } from "@ui-sdk/react/tree";
import { FileText, Folder, FolderInput } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { type NavigationItem, NavigationTree } from "../navigation/navigation-tree";

const directoryOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");

const ancestorFolders = (path: string) => {
  const ancestry = [];
  for (let folder = directoryOf(path); folder; folder = directoryOf(folder)) ancestry.push(folder);
  return ancestry;
};

export interface MovableFileTreeProps {
  items: readonly TreeItemData[];
  paths: readonly string[];
  directoryEntries: readonly string[];
  label: string;
  selected: string | null;
  expanded: string[];
  onExpandedChange: (expanded: string[]) => void;
  onSelect: (path: string) => void;
  onMove: (path: string, destination: string) => void;
}

const directoryPaths = (paths: readonly string[]) => {
  const directories = new Set<string>();
  for (const path of paths) {
    for (const folder of ancestorFolders(path)) directories.add(folder);
  }
  return directories;
};

export const MovableFileTree = ({
  paths,
  directoryEntries,
  items,
  label,
  selected,
  expanded,
  onExpandedChange,
  onSelect,
  onMove,
}: MovableFileTreeProps) => {
  const root = useRef<HTMLDivElement>(null);
  const focusPath = useRef<string>(null);
  const folders = directoryPaths([...paths, ...directoryEntries]);
  const destinationPath = (path: string, folder: string) => [folder, path.split("/").at(-1)].filter(Boolean).join("/");
  const canMove = (source: string, destination: string) =>
    paths.includes(source) && !paths.includes(destination) && !folders.has(destination);

  useLayoutEffect(() => {
    const path = focusPath.current;
    if (!path || !paths.includes(path)) return;
    focusPath.current = null;
    root.current
      ?.querySelector<HTMLElement>(`[data-navigation-value="${CSS.escape(path)}"]`)
      ?.focus({ preventScroll: true });
  }, [paths]);

  const move = (path: string, destination: string) => {
    focusPath.current = destination;
    const collapsed = ancestorFolders(destination).filter((folder) => !expanded.includes(folder));
    if (collapsed.length) onExpandedChange([...expanded, ...collapsed]);
    onMove(path, destination);
  };
  const dragTarget = (path: string, { x, y }: { x: number; y: number }) => {
    const hit = root.current?.ownerDocument.elementFromPoint(x, y);
    if (!hit || !root.current?.contains(hit)) return;
    const row = hit.closest<HTMLElement>("[data-navigation-value]");
    const id = row?.dataset.navigationValue;
    const target = row ?? root.current.querySelector<HTMLElement>("[role=tree]");
    const intoFolder = id && folders.has(id);
    const folder = intoFolder ? id : directoryOf(id ?? "");
    const destination = destinationPath(path, folder);
    if (!target || !canMove(path, destination)) return;
    const bounds = row?.querySelector(':scope > [data-slot="tree-label"]')?.getBoundingClientRect();
    const edge = bounds && y < bounds.top + bounds.height / 2 ? "before" : "after";
    const placement = intoFolder ? "inside" : edge;
    return {
      target,
      placement: row ? placement : "end",
      commit: () => move(path, destination),
    } as const;
  };

  const navigationItem = (node: TreeItemData): NavigationItem => ({
    value: node.value,
    label: node.label,
    icon: node.children ? <Folder aria-hidden="true" /> : <FileText aria-hidden="true" />,
    children: node.children?.map(navigationItem),
    actions: node.children
      ? undefined
      : ["", ...folders].flatMap((folder) => {
          const destination = destinationPath(node.value, folder);
          if (!canMove(node.value, destination)) return [];
          return [
            {
              label: folder ? `Move to folder ${folder}` : "Move to Files root",
              icon: FolderInput,
              run: () => move(node.value, destination),
            },
          ];
        }),
  });
  return (
    <div ref={root} css={{ blockSize: "100%" }}>
      <NavigationTree
        label={label}
        items={items.map(navigationItem)}
        value={selected}
        expanded={expanded}
        onExpandedChange={onExpandedChange}
        onSelect={(path) => {
          if (paths.includes(path)) onSelect(path);
        }}
        resolveDropItem={dragTarget}
        reorderable
        flat
      />
    </div>
  );
};
