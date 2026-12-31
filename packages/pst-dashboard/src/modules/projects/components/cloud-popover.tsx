import { IconButton, Stack } from "@chakra-ui/react";
import { PopoverHeader, ScrollArea, Tooltip } from "@pstdio/ui";
import { Cloud, Settings } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { WorkbenchModuleContext } from "@/workbench/public/index";
import { WORKBENCH_SETTINGS_OPEN_COMMAND_ID } from "@/workbench/public/react";

interface CloudPopoverProps {
  ctx: WorkbenchModuleContext;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
}

export const CloudPopover = ({ ctx, title, children, footer }: CloudPopoverProps) => {
  const { t } = useTranslation("projects");
  const settingsLabel = t("cloudStatus.settings", { defaultValue: "Cloud settings" });
  return (
    <Stack gap="0" minW="0" minH="0" maxH="min(calc(70dvh - 2px), var(--available-height, 70dvh))" overflow="hidden">
      <PopoverHeader
        title={title}
        icon={<Cloud size={16} aria-hidden />}
        flexShrink="0"
        actions={
          <Tooltip content={settingsLabel}>
            <IconButton
              size="2xs"
              variant="ghost"
              aria-label={settingsLabel}
              onClick={() => void ctx.commands.executeCommand(WORKBENCH_SETTINGS_OPEN_COMMAND_ID, { panelId: "cloud" })}
            >
              <Settings size={16} aria-hidden />
            </IconButton>
          </Tooltip>
        }
      />
      <ScrollArea minH="0" viewportProps={{ minH: "0", flex: "1" }} contentProps={{ px: "md", pb: "sm" }}>
        {children}
      </ScrollArea>
      {footer}
    </Stack>
  );
};
