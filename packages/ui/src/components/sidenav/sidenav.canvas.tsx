import { Badge, Box, Button, Input, Stack, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import {
  Bell,
  Copy,
  EllipsisVertical,
  FileText,
  Folder,
  Home,
  Pencil,
  Plus,
  Search,
  Settings,
  Star,
  Trash2,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { ResizableSplitLayout } from "@/components/layout/resizable-split-layout";
import type { ResourceContextAction } from "@/components/overlays/resource-context-menu";
import {
  resolveSessionIndicatorColor,
  resolveSessionIndicatorIcon,
  type SessionCompletionStatus,
} from "@/components/primitives/session-indicator";
import type { TreeListSection } from "../tree-list/tree-list.types";
import { Sidenav } from "./sidenav";
import { useSidenavStore } from "./sidenav.store";

const sidenavSections: TreeListSection[] = [
  {
    id: "top-level",
    nodes: [
      { id: "home", label: "Home", icon: <Home size={14} />, isNavigable: true },
      { id: "notifications", label: "Notifications", icon: <Bell size={14} />, isNavigable: true },
    ],
  },
  {
    id: "docs",
    label: "Documentation",
    actions: [{ id: "add-doc", label: "Add document", icon: <Plus size={14} /> }],
    nodes: [
      {
        id: "overview",
        label: "Overview",
        icon: <FileText size={14} />,
        isNavigable: true,
        navigationIntent: { id: "docs/open", payload: { slug: "overview" } },
        actions: [
          { id: "edit", label: "Edit", icon: <Pencil size={14} /> },
          {
            id: "more",
            label: "More actions",
            icon: <EllipsisVertical size={14} />,
            menuItems: [
              { id: "rename", label: "Rename" },
              { id: "duplicate", label: "Duplicate", icon: <Copy size={14} /> },
              { id: "delete", label: "Delete", icon: <Trash2 size={14} /> },
            ],
          },
        ],
      },
      {
        id: "guides",
        label: "Guides",
        icon: <Folder size={14} />,
        children: [
          {
            id: "projects",
            label: "Projects",
            icon: <Folder size={14} />,
            children: [
              {
                id: "projects-create",
                label: "Create a project",
                icon: <FileText size={14} />,
                isNavigable: true,
              },
              {
                id: "projects-settings",
                label: "Project settings",
                icon: <Star size={14} />,
                isNavigable: true,
                children: [
                  {
                    id: "projects-settings-advanced",
                    label: "Advanced",
                    isNavigable: true,
                  },
                ],
              },
            ],
          },
          {
            id: "pipelines",
            label: "Pipelines",
            icon: <Folder size={14} />,
            children: [
              {
                id: "pipelines-author",
                label: "Author pipeline",
                icon: <FileText size={14} />,
                isNavigable: true,
                actions: [
                  {
                    id: "more",
                    label: "More actions",
                    icon: <EllipsisVertical size={14} />,
                    menuItems: [
                      { id: "rename", label: "Rename" },
                      { id: "delete", label: "Delete", icon: <Trash2 size={14} /> },
                    ],
                  },
                ],
              },
              {
                id: "pipelines-run",
                label: "Run pipeline",
                icon: <FileText size={14} />,
                isNavigable: true,
                disabled: true,
                description: "Coming soon",
              },
            ],
          },
        ],
      },
    ],
  },
  {
    id: "settings",
    label: "Settings",
    nodes: [
      {
        id: "workspace",
        label: "Workspace",
        icon: <Settings size={14} />,
        isNavigable: true,
      },
    ],
  },
];
const sessionStatuses: SessionCompletionStatus[] = [
  "in_progress",
  "awaiting_input",
  "completed",
  "failed",
  "cancelled",
];
const coloredSessionSections: TreeListSection[] = [
  {
    id: "sessions",
    label: "Sessions",
    nodes: sessionStatuses.map((status) => ({
      id: status,
      label: status.replaceAll("_", " "),
      icon: (() => {
        const IconComponent = resolveSessionIndicatorIcon(status);
        return <IconComponent size={14} />;
      })(),
      iconColor: resolveSessionIndicatorColor(status),
      isNavigable: true,
      navigationIntent: { id: `session/${status}` },
    })),
  },
];
interface SidenavShellProps {
  storageKey: string;
  sections?: TreeListSection[];
  header?: ReactNode;
  contextActions?: ResourceContextAction[];
}
const SidenavShell = (props: SidenavShellProps) => {
  const { storageKey, sections = sidenavSections, header, contextActions } = props;
  const [activeNodeId, setActiveNodeId] = useState<string | null>("overview");
  const [navigationOutput, setNavigationOutput] = useState("No navigation yet");
  const [openState, setOpenState] = useState(true);
  const openSidenav = useSidenavStore(storageKey, (state) => state.openSidenav);
  const closeSidenav = useSidenavStore(storageKey, (state) => state.closeSidenav);
  const setSidenavOpen = (open: boolean) => {
    if (open) openSidenav();
    else closeSidenav();
  };
  return (
    <div
      className="pstdio-stack"
      style={{
        alignItems: "stretch",
        height: "560px",
        borderWidth: "1px",
        borderStyle: "solid",
        borderColor: "var(--pstdio-border-subtle)",
      }}
    >
      <ResizableSplitLayout
        flex="1"
        minH="0"
        minW="0"
        collapsed={!openState}
        defaultSizePx={240}
        minSizePx={200}
        maxSizePx={480}
        contentMinSizePx={320}
        resizeLabel="Resize sidenav"
        onCollapsedChange={(collapsed) => setSidenavOpen(!collapsed)}
        resizablePanel={
          <Sidenav
            storageKey={storageKey}
            sections={sections}
            contextActions={contextActions}
            activeNodeId={activeNodeId}
            resizable={false}
            width="full"
            header={
              header ?? (
                <div className="pstdio-row" style={{ gap: "calc(var(--ui-spacing) * 2)", width: "100%" }}>
                  <Search size={14} />
                  <Input size="sm" placeholder="Search docs" />
                </div>
              )
            }
            footer={
              <div className="pstdio-row" style={{ justifyContent: "space-between", width: "100%" }}>
                <Text textStyle="paragraph/XS/regular" color="fg.muted">
                  Footer actions stay visible
                </Text>
                <Button size="xs" variant="ghost">
                  Help
                </Button>
              </div>
            }
            onOpenChange={setOpenState}
            onNavigate={(event) => {
              setActiveNodeId(event.nodeId);
              setNavigationOutput(`${event.nodeId} (${event.intent?.id ?? "no-intent"})`);
            }}
          />
        }
        contentPanel={
          <div
            className="pstdio-stack"
            style={{
              flex: "1",
              padding: "calc(var(--ui-spacing) * 4)",
              gap: "calc(var(--ui-spacing) * 3)",
              minWidth: 0,
            }}
          >
            <div className="pstdio-row" style={{ gap: "calc(var(--ui-spacing) * 2)", flexWrap: "wrap" }}>
              <Button size="sm" onClick={openSidenav}>
                Reopen Sidenav
              </Button>
              <Badge colorPalette={openState ? "green" : "orange"}>{openState ? "Open" : "Hidden"}</Badge>
            </div>

            <Box borderWidth="1px" borderColor="border.subtle" borderRadius="md" p="3">
              <Text textStyle="paragraph/S/medium">Navigation output</Text>
              <Text textStyle="paragraph/S/regular" color="fg.muted">
                {navigationOutput}
              </Text>
            </Box>

            <Box borderWidth="1px" borderColor="border.subtle" borderRadius="md" p="3" flex="1">
              <Text textStyle="paragraph/S/regular" color="fg.muted">
                Content area reclaims width when sidenav is hidden.
              </Text>
            </Box>
          </div>
        }
      />
    </div>
  );
};
const meta: CanvasMeta<typeof Sidenav> = {
  title: "UI V1/Design system/Components/Navigation/Sidebar",
  component: Sidenav,
  fullscreen: true,
};
export default meta;
type Story = CanvasFrame<typeof Sidenav>;
export const DefaultDocsTree: Story = {
  id: "components-navigation-sidenav--default-docs-tree",
  render: () => <SidenavShell storageKey="preview-sidenav-default" />,
};
export const HeaderAndFooterLayout: Story = {
  id: "components-navigation-sidenav--header-and-footer-layout",
  render: () => <SidenavShell storageKey="preview-sidenav-layout" />,
};
export const HiddenWithExternalReopen: Story = {
  id: "components-navigation-sidenav--hidden-with-external-reopen",
  render: () => <SidenavShell storageKey="preview-sidenav-reopen" />,
  description: "Hide the sidenav by dragging past the collapse threshold and reopen from the external button.",
};
export const PersistenceRestore: Story = {
  id: "components-navigation-sidenav--persistence-restore",
  render: () => <SidenavShell storageKey="preview-sidenav-persist" />,
  description: "Expand or collapse nodes, hide the sidenav, then reload the frame to verify persisted state restore.",
};
const WholeSidenavContextMenuStory = () => {
  const [notificationsVisible, setNotificationsVisible] = useState(true);
  const sections = sidenavSections.map((section) => ({
    ...section,
    nodes: section.nodes.filter((node) => node.id !== "notifications" || notificationsVisible),
  }));
  const contextActions: ResourceContextAction[] = [
    {
      key: "notifications",
      label: notificationsVisible ? "Hide Notifications" : "Show Notifications",
      icon: notificationsVisible ? <Bell size={14} /> : <Plus size={14} />,
      onClick: () => setNotificationsVisible((visible) => !visible),
    },
  ];
  return <SidenavShell storageKey="preview-sidenav-context-menu" sections={sections} contextActions={contextActions} />;
};
export const WholeSidenavContextMenu: Story = {
  id: "components-navigation-sidenav--whole-sidenav-context-menu",
  render: () => <WholeSidenavContextMenuStory />,
  description: "Right-click the header, navigation tree, empty space, or footer to customize Sidenav items.",
};
export const NamespaceIsolation: Story = {
  id: "components-navigation-sidenav--namespace-isolation",
  render: () => {
    return (
      <Stack direction={{ base: "column", lg: "row" }} gap="4" p="4">
        <div style={{ flex: "1", minWidth: 0 }}>
          <Text mb="2" textStyle="paragraph/S/medium">
            Sidenav A
          </Text>
          <SidenavShell storageKey="preview-sidenav-namespace-a" sections={sidenavSections} />
        </div>
        <div style={{ flex: "1", minWidth: 0 }}>
          <Text mb="2" textStyle="paragraph/S/medium">
            Sidenav B
          </Text>
          <SidenavShell storageKey="preview-sidenav-namespace-b" sections={sidenavSections} />
        </div>
      </Stack>
    );
  },
};
export const ColoredSessionIcons: Story = {
  id: "components-navigation-sidenav--colored-session-icons",
  render: () => <SidenavShell storageKey="preview-sidenav-colored-icons" sections={coloredSessionSections} />,
  description: "Sidenav nodes can provide iconColor so status-driven icons keep their semantic colors.",
};
