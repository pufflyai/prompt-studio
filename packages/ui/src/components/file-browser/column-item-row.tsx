import { ChevronRight, FileText, Folder } from "lucide-react";
import type { DragEvent } from "react";
import { ListRow } from "@/components/list-row/list-row";
import { type ResourceContextAction, ResourceContextMenu } from "@/components/overlays/resource-context-menu";
import type { ColumnFileItem } from "./column-file-paths";

interface ColumnItemRowProps<T extends ColumnFileItem> {
  item: T;
  columnIndex: number;
  breadcrumb: T[];
  selectedFolderId?: string;
  activeFileId: string | null;
  allowContextMenu: boolean;
  canDeleteItem?: (item: T, path: T[]) => boolean;
  onFolderOpen?: (folder: T, path: T[]) => void;
  onFileOpen?: (file: T, path: T[]) => void;
  onDeleteItem?: (item: T, path: T[]) => void;
  onDownloadFile?: (file: T, path: T[]) => void;
  onDragOver: (event: DragEvent) => void;
  onDropToFolder: (event: DragEvent, folder: T | null, path: T[]) => void;
  onUpdateSelectedPath: (nextPath: string[]) => void;
  onUpdateActiveFileId: (nextActiveFileId: string | null) => void;
}

export const ColumnItemRow = <T extends ColumnFileItem>(props: ColumnItemRowProps<T>) => {
  const {
    item,
    columnIndex,
    breadcrumb,
    selectedFolderId,
    activeFileId,
    allowContextMenu,
    canDeleteItem,
    onFolderOpen,
    onFileOpen,
    onDeleteItem,
    onDownloadFile,
    onDragOver,
    onDropToFolder,
    onUpdateSelectedPath,
    onUpdateActiveFileId,
  } = props;

  const isFolder = item.type === "folder";
  const itemPath = [...breadcrumb, item];
  const canDownloadFile = Boolean(onDownloadFile) && !isFolder;
  const allowDelete = Boolean(onDeleteItem) && (canDeleteItem ? canDeleteItem(item, itemPath) : true);
  const isSelectedFolder = selectedFolderId === item.id;
  const isActiveFile = !isFolder && activeFileId === item.id;

  const handleItemClick = () => {
    const basePathIds = breadcrumb.slice(0, columnIndex).map((entry) => entry.id);

    if (isFolder) {
      const nextPath = [...basePathIds, item.id];
      onUpdateSelectedPath(nextPath);
      onUpdateActiveFileId(null);
      onFolderOpen?.(item, itemPath);
      return;
    }

    onUpdateSelectedPath(basePathIds);
    onUpdateActiveFileId(item.id);
    onFileOpen?.(item, itemPath);
  };

  const actions: ResourceContextAction[] = [];
  if (allowContextMenu && canDownloadFile) {
    actions.push({ key: "download", label: "Download", onClick: () => onDownloadFile?.(item, itemPath) });
  }
  if (allowContextMenu && allowDelete) {
    actions.push({
      key: "delete",
      label: "Delete",
      isDestructive: true,
      onClick: () => onDeleteItem?.(item, itemPath),
    });
  }
  const Icon = isFolder ? Folder : FileText;

  const content = (
    <ListRow
      variant="compact"
      isSelected={isSelectedFolder || isActiveFile}
      id={item.id}
      label={item.name}
      description={item.meta}
      icon={<Icon size={14} aria-hidden />}
      endContent={isFolder ? <ChevronRight size={14} aria-hidden /> : undefined}
      onActivate={handleItemClick}
    />
  );

  return (
    <ResourceContextMenu actions={actions} contentMinWidth="180px">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: File drops are supplemental to the folder and upload actions. */}
      <div
        style={{ width: "100%" }}
        onDragOver={isFolder ? onDragOver : undefined}
        onDrop={(event) => onDropToFolder(event, item, itemPath)}
      >
        {content}
      </div>
    </ResourceContextMenu>
  );
};
