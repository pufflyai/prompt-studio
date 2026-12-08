/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { Menu, MenuContent, MenuItem, MenuItemIcon, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu";
import { Toolbar, ToolbarButton } from "@ui-sdk/react/toolbar";
import { Ellipsis, type LucideIcon } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { IconButtonTooltip } from "../../components/icon-button";
import { useWorkbenchDockPositions } from "./mode";
import { Panel } from "./panel";
import { WorkbenchBody, WorkbenchScroll } from "./surfaces";

export interface WorkbenchAction {
  id: string;
  label: string;
  icon: LucideIcon;
  run: () => void;
  pressed?: boolean;
  disabled?: boolean;
  shortcut?: string;
}

const rail = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "var(--pstdio-space-xs)",
  padding: "var(--pstdio-space-xs) 0",
  border: 0,
  borderRadius: 0,
  background: "transparent",
  '& :is([data-slot="toolbar-button"], [data-slot="menu-trigger"])': {
    flex: "none",
    "&[aria-pressed=true]:not([data-disabled])": {
      backgroundColor: "var(--pstdio-surface-selected)",
      color: "var(--ui-foreground)",
    },
  },
});

export const WorkbenchActionBar = ({
  label,
  tools,
  menu,
  footer,
}: {
  label: string;
  tools: readonly WorkbenchAction[];
  menu?: { label: string; groups: readonly (readonly WorkbenchAction[])[] };
  footer?: ReactNode;
}) => {
  const { activity } = useWorkbenchDockPositions();
  return (
    <Panel
      navigation
      aria-label={label}
      header={<div aria-hidden="true" css={{ blockSize: "var(--pstdio-space-xl)" }} />}
    >
      <WorkbenchBody
        footer={
          footer && (
            <footer css={{ display: "grid", justifyItems: "center", paddingBlock: "var(--pstdio-space-md)" }}>
              {footer}
            </footer>
          )
        }
      >
        <WorkbenchScroll label={label}>
          <Toolbar aria-label={label} orientation="vertical" css={rail} loop>
            {tools.map(({ id, label, icon: Icon, run, disabled, pressed, shortcut }) => (
              <IconButtonTooltip key={id} label={shortcut ? `${label} (${shortcut})` : label}>
                <ToolbarButton
                  aria-label={label}
                  aria-pressed={pressed}
                  aria-keyshortcuts={shortcut}
                  className="pstdio-action-quiet"
                  data-size="xs"
                  disabled={disabled}
                  onClick={run}
                >
                  <Icon data-pstdio-icon="base" aria-hidden="true" />
                </ToolbarButton>
              </IconButtonTooltip>
            ))}
            {menu && (
              <Menu>
                <IconButtonTooltip label={menu.label}>
                  <MenuTrigger
                    aria-label={menu.label}
                    className="pstdio-action-quiet"
                    data-size="xs"
                    render={<ToolbarButton />}
                  >
                    <Ellipsis data-pstdio-icon="base" aria-hidden="true" />
                  </MenuTrigger>
                </IconButtonTooltip>
                <MenuContent side={activity === "right" ? "left" : "right"} align="start" aria-label={menu.label}>
                  {menu.groups.map((group, index) => (
                    <Fragment key={group[0]?.id ?? index}>
                      {index > 0 && <MenuSeparator />}
                      {group.map(({ id, label, icon: Icon, run, disabled }) => (
                        <MenuItem key={id} value={id} disabled={disabled} onSelect={run}>
                          <MenuItemIcon>
                            <Icon aria-hidden="true" />
                          </MenuItemIcon>
                          {label}
                        </MenuItem>
                      ))}
                    </Fragment>
                  ))}
                </MenuContent>
              </Menu>
            )}
          </Toolbar>
        </WorkbenchScroll>
      </WorkbenchBody>
    </Panel>
  );
};
