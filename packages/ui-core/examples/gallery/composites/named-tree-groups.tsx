/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
  IconButtonTooltip,
  Menu,
  MenuContent,
  MenuContextTrigger,
  MenuItem,
  MenuItemIcon,
  MenuTrigger,
  Tree,
  TreeItem,
  TreeItemLabel,
  TreeNameInput,
} from "@pstdio/ui-core/components";
import { ChevronRight, Ellipsis, FileText, Pencil } from "lucide-react";
import { useId, useRef, useState } from "react";
import { row } from "../layout";
import { collectionSurface } from "./collection-layout";

const sectionHeader = css({
  textTransform: "uppercase",
  letterSpacing: "var(--pstdio-letter-spacing-caps)",
  fontSize: "var(--pstdio-font-caption)",
  color: "var(--ui-muted-foreground)",
  paddingInline: "var(--pstdio-space-md)",
  minBlockSize: "var(--pstdio-control-height-xs)",
  margin: 0,
});

export const NamedTreeGroups = () => {
  const [name, setName] = useState("Research");
  const [editing, setEditing] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);
  const renaming = useRef(false);
  const heading = useId();
  const closeEditor = (restore: boolean) => {
    renaming.current = false;
    setEditing(false);
    if (restore) requestAnimationFrame(() => menu.current?.focus());
  };

  return (
    <div css={collectionSurface}>
      <Collapsible defaultOpen>
        <Menu>
          <div css={[row, { flexWrap: "nowrap", paddingInlineEnd: "var(--ui-spacing)", gap: "var(--ui-spacing)" }]}>
            {editing ? (
              <div css={{ flex: 1, paddingInlineStart: "var(--ui-spacing)" }}>
                <TreeNameInput
                  label="Group name"
                  value={name}
                  onConfirm={(text) => {
                    if (text) setName(text);
                    closeEditor(true);
                  }}
                  onCancel={closeEditor}
                />
              </div>
            ) : (
              <MenuContextTrigger
                render={
                  <CollapsibleTrigger
                    css={[
                      sectionHeader,
                      {
                        flex: 1,
                        justifyContent: "flex-start",
                        border: 0,
                        borderRadius: "var(--ui-radius)",
                        backgroundColor: "transparent",
                        cursor: "pointer",
                        "&:is(:hover, :focus-visible, :active, [aria-expanded='true'], [data-open])": {
                          backgroundColor: "transparent",
                          color: "var(--ui-foreground)",
                        },
                        "&[aria-expanded='true'] > svg": { rotate: "90deg" },
                      },
                    ]}
                    onKeyDown={(event) => {
                      if (event.key !== "F2") return;
                      event.preventDefault();
                      setEditing(true);
                    }}
                    aria-keyshortcuts="F2"
                  />
                }
              >
                {name} <ChevronRight data-pstdio-icon="small" aria-hidden="true" />
              </MenuContextTrigger>
            )}
            <IconButtonTooltip label={`${name} group actions`}>
              <MenuTrigger ref={menu} className="pstdio-action-quiet" data-size="xs">
                <Ellipsis aria-hidden="true" />
              </MenuTrigger>
            </IconButtonTooltip>
          </div>
          <MenuContent finalFocus={() => (renaming.current ? null : menu.current)}>
            <MenuItem
              value="rename"
              onSelect={() => {
                renaming.current = true;
                setEditing(true);
              }}
            >
              <MenuItemIcon>
                <Pencil aria-hidden="true" />
              </MenuItemIcon>
              Rename group
            </MenuItem>
          </MenuContent>
        </Menu>
        <CollapsiblePanel>
          <Tree aria-label={name} className="pstdio-tree" data-flat data-section>
            <TreeItem value="interviews">
              <TreeItemLabel>
                <FileText data-pstdio-icon="base" aria-hidden="true" /> Interview notes
              </TreeItemLabel>
            </TreeItem>
            <TreeItem value="findings">
              <TreeItemLabel>
                <FileText data-pstdio-icon="base" aria-hidden="true" /> Usability findings
              </TreeItemLabel>
            </TreeItem>
          </Tree>
        </CollapsiblePanel>
      </Collapsible>
      <h4
        id={heading}
        css={[row, sectionHeader, { borderBlockStart: "var(--pstdio-border-width) solid var(--pstdio-border-subtle)" }]}
      >
        Shared
      </h4>
      <Tree aria-labelledby={heading} className="pstdio-tree" data-flat data-section>
        <TreeItem value="guide">
          <TreeItemLabel>
            <FileText data-pstdio-icon="base" aria-hidden="true" /> Design guide
          </TreeItemLabel>
        </TreeItem>
      </Tree>
    </div>
  );
};
