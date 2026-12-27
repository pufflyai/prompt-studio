import { IconButton } from "@chakra-ui/react";
import { ListRow, ScopedMenu as Menu, Portal } from "@pstdio/ui";
import { Download, Ellipsis, Trash2 } from "lucide-react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";

interface InstallationMenuProps {
  disabled: boolean;
  restricted: boolean;
  exporting?: boolean;
  onExport?: () => void;
  onUninstall: () => void;
}

export const InstallationMenu = ({ disabled, restricted, exporting, onExport, onUninstall }: InstallationMenuProps) => {
  const { t } = useTranslation("projects", { keyPrefix: "projectSettings.extensionsPanel" });
  const pending = useRef(false);
  return (
    <Menu.Root
      positioning={{ placement: "bottom-end" }}
      onSelect={({ value }) => {
        if (value === "export") onExport?.();
        if (value === "delete") pending.current = true;
      }}
      onExitComplete={() => {
        // Let the menu return focus before opening the confirmation.
        if (pending.current && !disabled && !restricted) onUninstall();
        pending.current = false;
      }}
    >
      <Menu.Trigger asChild>
        <IconButton
          loading={exporting}
          disabled={disabled || exporting || (restricted && !onExport)}
          aria-label={t("detail.manage")}
          title={t("detail.manage")}
          variant="outline"
          size="sm"
          data-testid="extension-manage"
        >
          <Ellipsis />
        </IconButton>
      </Menu.Trigger>
      <Portal>
        <Menu.Positioner>
          <Menu.Content>
            {onExport && (
              <Menu.Item value="export" disabled={disabled || exporting} data-testid="extension-export" asChild>
                <ListRow asChild variant="full-width" label={t("detail.exportZip")} icon={<Download />} />
              </Menu.Item>
            )}
            {onExport && <Menu.Separator />}
            <Menu.Item
              value="delete"
              disabled={disabled || restricted || exporting}
              data-testid="extension-delete"
              asChild
            >
              <ListRow asChild variant="full-width" tone="danger" label={`${t("delete")}…`} icon={<Trash2 />} />
            </Menu.Item>
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
    </Menu.Root>
  );
};
