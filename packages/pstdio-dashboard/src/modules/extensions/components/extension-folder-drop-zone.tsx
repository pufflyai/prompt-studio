import { FolderPlus } from "lucide-react";
import { type DragEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { useActionError } from "@/shared/components/use-action-error";
import { Spinner } from "../../../shared/components/spinner";

export interface ExtensionFolderDropZoneProps {
  /** Status text for the folder copy while it is running. */
  addingLabel?: string;
  onDropFolder: (directory: FileSystemDirectoryEntry) => void;
}

const carriesFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files");

export const ExtensionFolderDropZone = (props: ExtensionFolderDropZoneProps) => {
  const { addingLabel, onDropFolder } = props;
  const { showError, errorNotice, clearError } = useActionError();
  const { t } = useTranslation("projects");
  const [dragging, setDragging] = useState(false);
  const adding = addingLabel !== undefined;

  const handleDragOver = (event: DragEvent) => {
    if (adding || !carriesFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setDragging(true);
  };

  const handleDragLeave = (event: DragEvent) => {
    // Moving onto a child element fires dragleave on the zone too; only leaving the zone counts.
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setDragging(false);
  };

  const handleDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (adding) return;
    clearError();

    // Capture the directory during the drop event so Retry can read it again after edits.
    const entry = event.dataTransfer.items[0]?.webkitGetAsEntry();
    if (!entry?.isDirectory) {
      showError({ title: t("projectSettings.extensionsPanel.dropZone.notFolder") });
      return;
    }

    onDropFolder(entry as FileSystemDirectoryEntry);
  };

  return (
    <section
      aria-label={t("projectSettings.extensionsPanel.dropZone.title")}
      className="dashboard-file-drop"
      data-dragging={dragging || undefined}
      onDragEnter={handleDragOver}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      data-testid="extension-folder-drop-zone"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "var(--pstdio-space-xs)",
        position: "relative",
        alignItems: "center",
        paddingInline: "var(--pstdio-space-2xl)",
        paddingBlock: "var(--pstdio-space-xl)",
        color: "var(--ui-muted-foreground)",
      }}
    >
      {errorNotice}
      <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)" }}>
        {adding ? (
          <Spinner style={{ fontSize: 12 }} />
        ) : (
          <FolderPlus aria-hidden="true" style={{ width: 16, height: 16, flexShrink: 0 }} />
        )}
        <p className="dashboard-label-small" style={{ fontWeight: 500 }}>
          {addingLabel ?? t("projectSettings.extensionsPanel.dropZone.title")}
        </p>
      </div>
      <p className="dashboard-label-caption" style={{ color: "var(--pstdio-fg-disabled)" }}>
        {t("projectSettings.extensionsPanel.dropZone.hint")}
      </p>
    </section>
  );
};
