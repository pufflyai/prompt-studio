import { Button, Kbd, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import {
  ChevronDown,
  Circle,
  Copy,
  EllipsisVertical,
  FileText,
  Folder,
  Link,
  Plus,
  Star,
  Ticket,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { WorkspaceBadge } from "@/components/primitives/workspace-badge";
import { ScopedMenu as Menu } from "@/utils/scoped-overlays";
import { Portal } from "@/utils/ui-scope";
import { ListRow } from "./list-row";
import type { ListRowItem } from "./list-row.types";

const meta: CanvasMeta<typeof ListRow> = {
  title: "UI V1/Design system/Components/Data display/List row/Overview",
  component: ListRow,
  description:
    "Reusable row item surface for lists, menus, trees, and dense navigation. Authoring rows compose startContent previews, actionsVisibility=always, pressed/disabled toggle actions, and expandOnClick=false for separate group expansion. Tree List / Outliner demonstrates controlled multiselection and keyboard reordering. Descriptions remain available to assistive technology. RULE: Subtitles/descriptions must add distinct context and never contain the same information as the title.",
};
export default meta;
type Story = CanvasFrame<typeof ListRow>;
const baseItem: ListRowItem = {
  id: "overview",
  label: "Overview",
  icon: <FileText size={14} />,
};
const SectionLabel = (props: { children: string }) => (
  <Text textStyle="label/XS" color="fg.muted" textTransform="uppercase" letterSpacing="0.08em">
    {props.children}
  </Text>
);
export const States: Story = {
  id: "components-data-display-list-row--states",
  render: () => (
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xl)", maxWidth: "22rem" }}>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        <SectionLabel>Default</SectionLabel>
        <ListRow {...baseItem} />
        <ListRow {...{ ...baseItem, description: "Project entry point and high-level summary" }} />
        <ListRow {...baseItem} isSelected />
        <ListRow {...{ ...baseItem, label: "Run pipeline", description: "Coming soon", disabled: true }} />
      </div>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        <SectionLabel>Compact</SectionLabel>
        <ListRow {...baseItem} variant="compact" />
        <ListRow {...{ ...baseItem, description: "Project entry point and high-level summary" }} variant="compact" />
        <ListRow {...baseItem} variant="compact" isSelected />
        <ListRow
          {...{ ...baseItem, label: "Run pipeline", description: "Coming soon", disabled: true }}
          variant="compact"
        />
      </div>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        <SectionLabel>Empty State</SectionLabel>
        <ListRow id="empty-files" label="No files" variant="empty-state" disabled />
      </div>
    </div>
  ),
};
export const Tones: Story = {
  id: "components-data-display-list-row--tones",
  render: () => (
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xl)", maxWidth: "22rem" }}>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        <SectionLabel>Default tone</SectionLabel>
        <ListRow {...{ ...baseItem, label: "Open file" }} />
        <ListRow {...{ ...baseItem, label: "Open file" }} variant="compact" />
      </div>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        <SectionLabel>Danger tone</SectionLabel>
        <ListRow {...{ id: "delete", label: "Delete project", icon: <Trash2 size={14} /> }} tone="danger" />
        <ListRow
          {...{
            id: "delete-desc",
            label: "Delete project",
            description: "This action cannot be undone",
            icon: <Trash2 size={14} />,
          }}
          tone="danger"
        />
        <ListRow
          {...{ id: "delete-c", label: "Delete project", icon: <Trash2 size={14} /> }}
          tone="danger"
          variant="compact"
        />
      </div>
    </div>
  ),
};
export const Decorations: Story = {
  id: "components-data-display-list-row--decorations",
  render: () => (
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xl)", maxWidth: "22rem" }}>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        <SectionLabel>Indicator + colored icon</SectionLabel>
        <ListRow
          {...{
            ...baseItem,
            label: "Pipeline run",
            indicator: { icon: <Circle size={8} />, color: "green.500", tooltip: "Running" },
          }}
        />
        <ListRow
          {...{
            ...baseItem,
            label: "Starred",
            icon: <Star size={14} />,
            iconColor: "yellow.500",
          }}
        />
      </div>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        <SectionLabel>Two texts in a row</SectionLabel>
        <ListRow
          {...{
            id: "ticket",
            icon: <Ticket size={14} />,
            label: (
              <div className="pstdio-row" style={{ gap: "calc(var(--ui-spacing) * 2)" }}>
                <Text textStyle="label/M/regular" color="fg.muted" flexShrink={0}>
                  PST-1
                </Text>
                <Text textStyle="label/M/regular" truncate>
                  Ship the unified ListRow component
                </Text>
              </div>
            ),
          }}
        />
      </div>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        <SectionLabel>Tooltip on hover</SectionLabel>
        <ListRow {...{ ...baseItem, label: "Hover me", tooltip: "Project entry point" }} />
        <ListRow
          {...{
            ...baseItem,
            label: "With Kbd tooltip",
            tooltip: (
              <div className="pstdio-row" style={{ gap: "1px" }}>
                <Text textStyle="label/XS">Press</Text>
                <Kbd size="sm">⌘</Kbd>
                <Kbd size="sm">O</Kbd>
              </div>
            ),
          }}
        />
      </div>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        <SectionLabel>End content (Kbd)</SectionLabel>
        <ListRow
          {...{
            ...baseItem,
            label: "Open palette",
            endContent: (
              <div className="pstdio-row" style={{ gap: "1px" }}>
                <Kbd size="sm">⌘</Kbd>
                <Kbd size="sm">K</Kbd>
              </div>
            ),
          }}
        />
      </div>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        <SectionLabel>Truncation</SectionLabel>
        <ListRow
          {...{
            id: "long",
            icon: <FileText size={14} />,
            label:
              "An extremely long ticket title that absolutely will not fit inside the row and must therefore be truncated with an ellipsis",
            description:
              "Likewise, this description goes on and on, eventually wrapping or truncating depending on the available container width.",
          }}
        />
      </div>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        <SectionLabel>Workspace badge in subtitle slot</SectionLabel>
        <ListRow
          {...{
            id: "ws-sub-1",
            label: "Triage failing e2e suite",
            icon: <Ticket size={14} />,
            description: (
              <WorkspaceBadge
                workspaceType="worktree"
                shorthand="ws-3"
                attemptStatus={{ name: "Running", color: "blue" }}
                sessionStatus="completed"
                diffAdditions={42}
                diffDeletions={7}
              />
            ),
          }}
        />
        <ListRow
          {...{
            id: "ws-sub-2",
            label: "Migrate auth middleware",
            icon: <Ticket size={14} />,
            description: (
              <WorkspaceBadge
                workspaceType="folder"
                label="Project workspace"
                attemptStatus={{ name: "Failed", color: "red" }}
                sessionStatus="failed"
              />
            ),
          }}
          variant="compact"
        />
      </div>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        <SectionLabel>Workspace badge as end content</SectionLabel>
        <ListRow
          {...{
            id: "ws-1",
            label: "Triage failing e2e suite",
            description: "PST-128",
            icon: <Ticket size={14} />,
            endContent: (
              <WorkspaceBadge
                workspaceType="worktree"
                shorthand="ws-3"
                attemptStatus={{ name: "Running", color: "blue" }}
                sessionStatus="completed"
                diffAdditions={42}
                diffDeletions={7}
              />
            ),
          }}
        />
        <ListRow
          {...{
            id: "ws-2",
            label: "Migrate auth middleware",
            description: "PST-204",
            icon: <Ticket size={14} />,
            endContent: (
              <WorkspaceBadge
                workspaceType="folder"
                label="Project workspace"
                attemptStatus={{ name: "Failed", color: "red" }}
                sessionStatus="failed"
              />
            ),
          }}
          variant="compact"
        />
      </div>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        <SectionLabel>Right icon + long content</SectionLabel>
        <ListRow
          {...{
            id: "long-with-end",
            icon: <FileText size={14} />,
            label:
              "An extremely long ticket title that competes with end content for horizontal space and must truncate gracefully",
            description: "Plus a description that is also quite long and needs to share the row with a Kbd shortcut.",
            endContent: (
              <div className="pstdio-row" style={{ gap: "1px" }}>
                <Kbd size="sm">⌘</Kbd>
                <Kbd size="sm">↵</Kbd>
              </div>
            ),
          }}
        />
      </div>
    </div>
  ),
};
export const Interactions: Story = {
  id: "components-data-display-list-row--interactions",
  render: () => (
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xl)", maxWidth: "22rem" }}>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        <SectionLabel>Hover actions</SectionLabel>
        <ListRow
          {...{
            ...baseItem,
            actions: [
              { id: "add", label: "Add", icon: <Plus size={14} />, onAction: () => {} },
              {
                id: "more",
                label: "More",
                icon: <EllipsisVertical size={14} />,
                menuItems: [
                  { id: "copy-link", label: "Copy link", icon: <Link size={14} /> },
                  { id: "delete", label: "Delete", icon: <Trash2 size={14} /> },
                ],
              },
            ],
          }}
        />
      </div>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        <SectionLabel>Resource actions (right-click) with a tooltip</SectionLabel>
        <ListRow
          {...{
            ...baseItem,
            tooltip: "docs/overview.md",
            contextMenuItems: [
              { id: "rename", label: "Rename" },
              { id: "delete", label: "Delete", icon: <Trash2 size={14} /> },
            ],
          }}
        />
      </div>
    </div>
  ),
};
export const ShortcutSlots: Story = {
  id: "components-data-display-list-row--shortcut-slots",
  render: () => (
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xl)", maxWidth: "22rem" }}>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        <SectionLabel>Action tooltip with Kbd hint (hover the icon)</SectionLabel>
        <ListRow
          {...{
            ...baseItem,
            actions: [
              {
                id: "add",
                label: "Add",
                icon: <Plus size={14} />,
                tooltip: (
                  <div className="pstdio-row" style={{ gap: "calc(var(--ui-spacing) * 2)" }}>
                    <p>Add</p>
                    <Kbd>⌘N</Kbd>
                  </div>
                ),
                onAction: () => {},
              },
              { id: "copy", label: "Copy", icon: <Copy size={14} />, onAction: () => {} },
            ],
          }}
        />
      </div>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        <SectionLabel>Action menu items with trailing Kbd (open menu)</SectionLabel>
        <ListRow
          {...{
            ...baseItem,
            actions: [
              {
                id: "more",
                label: "More",
                icon: <EllipsisVertical size={14} />,
                menuItems: [
                  {
                    id: "copy-link",
                    label: "Copy link",
                    icon: <Link size={14} />,
                    endContent: <Kbd>⌘C</Kbd>,
                  },
                  {
                    id: "delete",
                    label: "Delete",
                    icon: <Trash2 size={14} />,
                    endContent: <Kbd>⌫</Kbd>,
                  },
                ],
              },
            ],
          }}
        />
      </div>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        <SectionLabel>Context menu items with trailing Kbd (right-click)</SectionLabel>
        <ListRow
          {...{
            ...baseItem,
            contextMenuItems: [
              { id: "rename", label: "Rename", endContent: <Kbd>F2</Kbd> },
              { id: "delete", label: "Delete", icon: <Trash2 size={14} />, endContent: <Kbd>⌫</Kbd> },
            ],
          }}
        />
      </div>
    </div>
  ),
};
const folderItem: ListRowItem = {
  id: "src",
  label: "src",
  icon: <Folder size={14} />,
  isContainer: true,
};
const ExpandableExample = () => {
  const [expanded, setExpanded] = useState(true);
  return (
    <ListRow
      {...folderItem}
      showExpandToggle
      isExpanded={expanded}
      onToggleExpand={() => setExpanded((current) => !current)}
    />
  );
};
export const Tree: Story = {
  id: "components-data-display-list-row--tree",
  render: () => (
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xl)", maxWidth: "22rem" }}>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        <SectionLabel>Expandable container</SectionLabel>
        <ExpandableExample />
      </div>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        <SectionLabel>Nested at depth</SectionLabel>
        <div className="pstdio-stack" style={{ gap: 0 }}>
          <ListRow {...folderItem} showExpandToggle isExpanded depth={0} variant="tree" />
          <ListRow {...{ ...baseItem, id: "nested-1", label: "index.ts" }} depth={1} variant="tree" />
          <ListRow
            {...{ ...folderItem, id: "components", label: "components" }}
            showExpandToggle
            isExpanded
            depth={1}
            variant="tree"
          />
          <ListRow {...{ ...baseItem, id: "nested-2", label: "button.tsx" }} depth={2} variant="tree" />
          <ListRow {...{ ...baseItem, id: "nested-3", label: "input.tsx" }} depth={2} variant="tree" isSelected />
        </div>
      </div>
    </div>
  ),
};
const dropdownItems: (ListRowItem & {
  id: string;
})[] = [
  {
    id: "open",
    label: "Open",
    icon: <FileText size={14} />,
    endContent: (
      <div className="pstdio-row" style={{ gap: "1px" }}>
        <Kbd size="sm">⌘</Kbd>
        <Kbd size="sm">O</Kbd>
      </div>
    ),
  },
  {
    id: "duplicate",
    label: "Duplicate",
    icon: <Copy size={14} />,
    endContent: (
      <div className="pstdio-row" style={{ gap: "1px" }}>
        <Kbd size="sm">⌘</Kbd>
        <Kbd size="sm">D</Kbd>
      </div>
    ),
  },
  {
    id: "copy-link",
    label: "Copy link",
    description: "Share a permalink to this item",
    icon: <Link size={14} />,
  },
  {
    id: "delete",
    label: "Delete",
    icon: <Trash2 size={14} />,
    disabled: true,
  },
];
const MenuExample = (props: { label: string }) => (
  <Menu.Root>
    <Menu.Trigger asChild>
      <Button>
        {props.label}
        <ChevronDown size={14} />
      </Button>
    </Menu.Trigger>
    <Portal>
      <Menu.Positioner>
        <Menu.Content>
          {dropdownItems.map((item) => (
            <Menu.Item key={item.id} value={item.id} disabled={item.disabled} asChild>
              <ListRow asChild {...item} variant="full-width" />
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Positioner>
    </Portal>
  </Menu.Root>
);
export const InsideMenu: Story = {
  id: "components-data-display-list-row--inside-menu",
  render: () => (
    <div>
      <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
        <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
          <SectionLabel>Full Width</SectionLabel>
          <MenuExample label="Open menu" />
        </div>
      </div>
    </div>
  ),
};

const MenuSurfaceExample = () => {
  const [updates, setUpdates] = useState(0);
  return (
    <div className="pstdio-stack" style={{ maxWidth: "18rem" }}>
      <ListRow
        id="destination"
        label={`Choose destination (${updates})`}
        menuItems={[
          {
            id: "preview",
            label: "Preview",
            description: "Keep the menu open while previewing",
            closeOnSelect: false,
            onAction: () => setUpdates((value) => value + 1),
          },
          { id: "done", label: "Done", onAction: () => setUpdates((value) => value + 1) },
        ]}
      />
    </div>
  );
};

export const MenuSurface: Story = {
  id: "components-data-display-list-row--menu-surface",
  render: () => <MenuSurfaceExample />,
};
