import "@pstdio/ui/style.css";
import { HStack, Icon, Image } from "@chakra-ui/react";
import { EmptyState, resolveIconComponent } from "@pstdio/ui";
import { DataTable } from "@pstdio/ui/data-table";
import { useState } from "react";
import { directoryView } from "./deployed-directory-view";

const fallback = resolveIconComponent("package");
function ExtensionIcon({ icon }: { icon: string | null }) {
  const [failed, setFailed] = useState<string>();
  if (icon?.includes("://") && icon !== failed)
    return (
      <Image
        src={icon}
        alt=""
        referrerPolicy="no-referrer"
        boxSize="3.5"
        flexShrink={0}
        onError={() => setFailed(icon)}
      />
    );
  return <Icon as={resolveIconComponent(icon ?? "") ?? fallback} boxSize="3.5" flexShrink={0} aria-hidden />;
}

export default directoryView(
  (client, cursor, signal) => client.commands["deployed.psx-list"].query({ cursor }).refresh(signal),
  ({ rows, actions, t }) => (
    <DataTable
      data={rows.map(({ id, displayName, description, version, icon }) => ({
        displayName: {
          display: (
            <HStack gap="sm">
              <ExtensionIcon icon={icon} />
              <span>{displayName}</span>
            </HStack>
          ),
          sortValue: displayName,
        },
        version: version ?? "—",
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
        version: t("cloud-workspaces.version", "Version"),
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
