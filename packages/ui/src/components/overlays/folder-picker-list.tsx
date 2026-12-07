import { Folder } from "lucide-react";
import { ListRow } from "@/components/list-row/list-row";
import type { FolderPickerEntry } from "./folder-picker-dialog";

interface FolderPickerListProps {
  entries: FolderPickerEntry[];
  query: string;
  isLoading?: boolean;
  isUnavailable?: boolean;
  disabled: boolean;
  onNavigate: (path: string) => void;
}

export const FolderPickerList = (props: FolderPickerListProps) => {
  const { entries, query, isLoading, isUnavailable, disabled, onNavigate } = props;
  const folders = entries.filter(
    (entry) => entry.isDirectory && entry.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  );
  return (
    <div className="folder-picker-list">
      <section className="folder-picker-rows" aria-label="Folders">
        {isLoading && <p className="folder-picker-hint">Loading folders...</p>}
        {!isLoading && isUnavailable && (
          <p className="folder-picker-hint">Choose another drive, enter a folder path, or go Home.</p>
        )}
        {!isLoading && !isUnavailable && folders.length === 0 && (
          <p className="folder-picker-hint">{query ? "No matching folders." : "This folder is empty."}</p>
        )}
        {!isLoading &&
          folders.map((entry) => (
            <ListRow
              key={entry.path}
              id={entry.path}
              label={entry.name}
              icon={<Folder />}
              disabled={disabled}
              onActivate={() => onNavigate(entry.path)}
            />
          ))}
      </section>
    </div>
  );
};
