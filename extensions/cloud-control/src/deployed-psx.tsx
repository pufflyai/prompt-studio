import { EmptyState } from "@pstdio/ui";
import { DataTable } from "@pstdio/ui/data-table";
import { directoryView } from "./deployed-directory-view";

export default directoryView(
  (client, cursor, signal) => client.commands["deployed.psx-list"].query({ cursor }).refresh(signal),
  ({ rows, actions, t }) => (
    <DataTable
      data={rows.map(({ id, displayName, description }) => ({
        displayName,
        publisher: id.split(".")[0],
        id,
        description,
      }))}
      fullWidth
      isReadOnly
      selectionMode="none"
      toolbarActions={actions}
      getRowId={(row) => String(row.id)}
      defaultSettings={{ rowNumbers: false, wrapRows: true }}
      initialPageSize={Number.MAX_SAFE_INTEGER}
      groupableColumns={["publisher"]}
      compactHeaders={{
        displayName: t("cloud-workspaces.psx-name", "Extension"),
        publisher: t("cloud-workspaces.psx-publisher", "Publisher"),
        id: t("cloud-workspaces.psx-id", "Extension ID"),
        description: t("cloud-workspaces.description", "Description"),
      }}
      contentPlaceholder={
        !rows.length ? (
          <EmptyState title={t("cloud-workspaces.psx-empty", "No extensions available on PSX.")} />
        ) : undefined
      }
    />
  ),
);
