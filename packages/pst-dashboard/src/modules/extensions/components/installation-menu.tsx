import { Button, Text } from "@chakra-ui/react";
import { ListRow, ScopedMenu as Menu, Portal } from "@pstdio/ui";
import { Check, Download, Ellipsis, Link2, SlidersHorizontal, Trash2 } from "lucide-react";
import { useContext, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { workbenchText } from "@/i18n/workbench-text";
import { ManualCopy } from "./extension-source";
import { DetailContext } from "./extensions-dialog-header";

interface InstallationMenuProps {
  disabled?: boolean;
  restricted?: boolean;
  exporting?: boolean;
  onConfigure?: () => void;
  onExport?: () => void;
  onUninstall?: () => void;
}

export const InstallationMenu = (props: InstallationMenuProps) => {
  const { disabled, restricted, exporting, onConfigure, onExport, onUninstall } = props;
  const { t } = useTranslation("projects", { keyPrefix: "projectSettings.extensionsPanel" });
  const { link, rememberManage } = useContext(DetailContext);
  const pending = useRef<string | undefined>(undefined);
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState<string>();
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  if (!onUninstall && !link) return null;
  const label = onUninstall ? t("detail.manage") : workbenchText("moreHeaderActions");
  const copyLink = async (path: string) => {
    const url = new URL(path, window.location.origin).href;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setManual(url);
    }
  };
  return (
    <>
      <Menu.Root
        positioning={{ placement: "bottom-end" }}
        onOpenChange={({ open }) => {
          if (open) setCopied(false);
        }}
        onSelect={({ value }) => {
          if (value === "copy" && link) void copyLink(link);
          if (value === "export") onExport?.();
          if (value === "delete" || value === "configure") pending.current = value;
        }}
        onExitComplete={() => {
          // Return focus before opening Settings or the confirmation.
          const action = pending.current;
          pending.current = undefined;
          if (disabled) return;
          if (action === "delete" && !restricted) onUninstall?.();
          if (action === "configure" && onConfigure) {
            rememberManage?.();
            onConfigure();
          }
        }}
      >
        <Menu.Trigger asChild>
          <Button
            loading={exporting}
            disabled={!link && (disabled || exporting || (restricted && !onExport && !onConfigure))}
            aria-label={label}
            title={label}
            variant="outline"
            size="sm"
            px="xs"
            data-extension-action="manage"
            data-testid="extension-manage"
          >
            {copied && <Check />}
            <Text as="span" role="status">
              {copied && workbenchText("linkCopied")}
            </Text>
            <Ellipsis />
          </Button>
        </Menu.Trigger>
        <Portal>
          <Menu.Positioner>
            <Menu.Content>
              {onConfigure && (
                <Menu.Item value="configure" disabled={disabled || exporting} asChild>
                  <ListRow asChild variant="full-width" label={t("detail.configure")} icon={<SlidersHorizontal />} />
                </Menu.Item>
              )}
              {link && (
                <Menu.Item value="copy" asChild>
                  <ListRow asChild variant="full-width" label={workbenchText("copyLink")} icon={<Link2 />} />
                </Menu.Item>
              )}
              {onExport && (
                <Menu.Item value="export" disabled={disabled || exporting} data-testid="extension-export" asChild>
                  <ListRow asChild variant="full-width" label={t("detail.exportZip")} icon={<Download />} />
                </Menu.Item>
              )}
              {onUninstall && (
                <>
                  {(onExport || onConfigure || link) && <Menu.Separator />}
                  <Menu.Item
                    value="delete"
                    disabled={disabled || restricted || exporting}
                    data-testid="extension-delete"
                    asChild
                  >
                    <ListRow asChild variant="full-width" tone="danger" label={`${t("delete")}…`} icon={<Trash2 />} />
                  </Menu.Item>
                </>
              )}
            </Menu.Content>
          </Menu.Positioner>
        </Portal>
      </Menu.Root>
      {manual && <ManualCopy label={workbenchText("copyLink")} value={manual} onClose={() => setManual(undefined)} />}
    </>
  );
};
