import { Avatar, Button, Icon, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ChevronRight, FileText, Folder, Home, MessageCircle } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Breadcrumb, type BreadcrumbProps } from "@/components/primitives/breadcrumb";
import { createCanvasExampleNavigator } from "@/docs/canvas-example-navigator";

type StoryFn = () => ReactNode;
const items = [
  {
    title: (
      <>
        <Icon as={Home} boxSize="14px" />
        Dashboard
      </>
    ),
    url: "/",
  },
  {
    title: (
      <>
        <Icon as={Folder} boxSize="14px" />
        Invoices
      </>
    ),
    url: "/invoices",
  },
  {
    title: (
      <>
        <Icon as={FileText} boxSize="14px" />
        Northwind Traders Q4 2024
      </>
    ),
  },
];
const meta: CanvasMeta<typeof Breadcrumb> = {
  title: "UI V1/Design system/Components/Navigation/Breadcrumb",
  component: Breadcrumb,
  decorators: [
    (Story: StoryFn) => (
      <div style={{ padding: "var(--pstdio-space-lg)", background: "var(--ui-background)" }}>
        <Story />
      </div>
    ),
  ],
  args: {
    items,
    separator: "/",
    separatorGap: "xs",
  },
};
export default {
  title: "UI V1/Design system/Components/Navigation/Breadcrumb",
  fullscreen: true,
};
const Default = {
  id: "components-navigation-breadcrumb--default",
};
const ResourceActionsExample = () => {
  const [title, setTitle] = useState("Meeting notes");
  return (
    <Breadcrumb
      items={[
        { title: "Notes" },
        {
          title,
          contextMenuActions: [
            {
              key: "rename",
              label: "Rename note",
              icon: <FileText size={14} />,
              onClick: () => setTitle("Renamed note"),
            },
          ],
        },
      ]}
      separator="/"
    />
  );
};
const ResourceActions: CanvasFrame<typeof Breadcrumb> = {
  id: "components-navigation-breadcrumb--resource-actions",
  render: () => <ResourceActionsExample />,
};
const IconSeparator = {
  id: "components-navigation-breadcrumb--icon-separator",
  args: {
    separator: <Icon as={ChevronRight} boxSize="12px" color="fg.muted" />,
  },
};
const Narrow = {
  id: "components-navigation-breadcrumb--narrow",
  args: {
    items: [
      {
        title: (
          <>
            <Icon as={Folder} boxSize="14px" />
            Projects
          </>
        ),
        url: "/",
      },
      {
        title: (
          <>
            <Icon as={FileText} boxSize="14px" />
            PS-246 Update chat panel styles and responsive properties panel
          </>
        ),
      },
    ],
  },
  decorators: [
    (Story: StoryFn) => (
      <div style={{ padding: "var(--pstdio-space-lg)", background: "var(--ui-background)", width: "220px" }}>
        <Story />
      </div>
    ),
  ],
};
const StaticAncestor = {
  id: "components-navigation-breadcrumb--static-ancestor",
  args: {
    items: [
      {
        title: (
          <>
            <Icon as={Folder} boxSize="14px" />
            Sessions
          </>
        ),
      },
      {
        title: (
          <>
            <Icon as={FileText} boxSize="14px" />
            Current session
          </>
        ),
      },
    ],
  },
};
// A breadcrumb that starts inside a Sidenav level leads with the project crumb, so the user can
// leave the level. The crumb sits next to the breadcrumb, like the project button in the navbar.
const ProjectCrumb = {
  id: "components-navigation-breadcrumb--project-crumb",
  args: {
    items: [
      {
        title: (
          <>
            <Icon as={MessageCircle} boxSize="14px" />
            Sessions
          </>
        ),
        url: "/sessions",
      },
      {
        title: (
          <>
            <Icon as={MessageCircle} boxSize="14px" />
            Level session
          </>
        ),
      },
    ],
  },
  render: (args: BreadcrumbProps) => (
    <div className="pstdio-row" style={{ gap: "var(--pstdio-space-md)", minWidth: 0 }}>
      <Button
        px="xs"
        variant="ghost"
        size="xs"
        minW="0"
        justifyContent="flex-start"
        _hover={{ bg: "bg.menu-item.hover" }}
        _active={{ bg: "bg.menu-item.selected" }}
      >
        <div className="pstdio-row" style={{ gap: "var(--pstdio-space-md)", minWidth: 0 }}>
          <Avatar.Root size="2xs">
            <Avatar.Fallback name="Prompt Studio" background="bg.muted" color="fg.muted" />
          </Avatar.Root>
          <Text textStyle="label/S/medium" truncate>
            Prompt Studio
          </Text>
        </div>
      </Button>
      <Text aria-hidden="true" color="fg.subtle" flexShrink={0}>
        /
      </Text>
      <Breadcrumb {...args} />
    </div>
  ),
};

const Examples = createCanvasExampleNavigator(meta, {
  Default,
  ResourceActions,
  IconSeparator,
  Narrow,
  StaticAncestor,
  ProjectCrumb,
});
const ExamplePage = { name: "Explore", render: () => <Examples /> };

export { ExamplePage as Default };
