import { Box } from "@chakra-ui/react";
import type { CanvasControls, CanvasFrame } from "@pstdio/canvas";
import { useState } from "react";
import { BlogIndexView } from "../../components/blog/blog-index-view";
import { PostView } from "../../components/blog/post-view";
import { DocsHomeView } from "../../components/docs/docs-home-view";
import { DocsPageView } from "../../components/docs/docs-page-view";
import { CommandPaletteModal } from "../../components/workbench/command-palette-modal";
import { ProjectTabsBar } from "../../components/workbench/project-tabs-bar";
import { ResourceSidebar } from "../../components/workbench/resource-sidebar";
import type { SiteSection } from "../../content/landing-pages";
import { SECTION_HOME } from "../../services/landing-route";
import {
  STORY_BLOG_HOME,
  STORY_DOCS_HOME,
  STORY_DOCUMENT,
  STORY_PAGES,
  STORY_POST,
  STORY_POST_DOCUMENT,
  STORY_POST_OUTLINE_DOCUMENT,
  STORY_SESSIONS,
} from "./landing-doc.fixtures";

const noop = () => {};

export default { title: "Website/Docs/Pages and blog" };

const pageSize = {
  narrow: { type: "boolean", label: "Narrow column" },
  dark: { type: "boolean", label: "Dark background" },
} satisfies CanvasControls;
const page = {
  args: { narrow: false, dark: false },
  controls: pageSize,
  decorators: [
    (Story, { args }) => (
      <Box
        className={args.dark ? "dark" : undefined}
        height="720px"
        maxW={args.narrow ? "sm" : "full"}
        bg="bg.subtle"
        p="panel-gap"
        display="flex"
        flexDirection="column"
      >
        <Story />
      </Box>
    ),
  ],
} satisfies CanvasFrame;

export const TabBarDocsSelected = {
  ...page,
  name: "Navigation tabs",
  args: { ...page.args, section: "docs" },
  controls: {
    ...pageSize,
    section: {
      type: "select",
      label: "Selected section",
      options: [
        { label: "Docs", value: "docs" },
        { label: "Blog", value: "blog" },
      ],
    },
  },
  render: ({ section }: { section: SiteSection }) => <TabBar selected={section} />,
};
const TabBar = (props: { selected: SiteSection }) => (
  <ProjectTabsBar
    windowed={false}
    selected={props.selected}
    sectionPath={(section) => SECTION_HOME[section]}
    onToggleWindowed={noop}
    onTitleBarPointerDown={noop}
    onTitleBarDoubleClick={noop}
    actionMenuOpen={false}
    onOpenActionMenu={noop}
  />
);
const ActionMenuTitleBar = () => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ProjectTabsBar
        windowed={false}
        selected="blog"
        sectionPath={(section) => SECTION_HOME[section]}
        onToggleWindowed={noop}
        onTitleBarPointerDown={noop}
        onTitleBarDoubleClick={noop}
        actionMenuOpen={open}
        onOpenActionMenu={() => setOpen(true)}
      />
      <CommandPaletteModal open={open} pages={STORY_PAGES} onClose={() => setOpen(false)} onNavigate={noop} />
    </>
  );
};

export const TabBarActionMenu = { ...page, name: "Action menu", render: () => <ActionMenuTitleBar /> };
export const MobileNavigation = {
  ...page,
  name: "Mobile navigation",
  args: { ...page.args, narrow: true },
  render: () => <CommandPaletteModal open pages={STORY_PAGES} onClose={noop} onNavigate={noop} />,
  description: "Mobile navigation fills the screen without focusing search on open.",
};
export const DocsSidebar = {
  ...page,
  name: "Sidebar",
  args: { ...page.args, blog: false, short: false },
  controls: {
    ...pageSize,
    blog: { type: "boolean", label: "Blog" },
    short: { type: "boolean", label: "Short window" },
  },
  render: ({ blog, short }: { blog: boolean; short: boolean }) => (
    <Box width="220px" height={short ? "320px" : "full"}>
      <ResourceSidebar page={blog ? STORY_POST : STORY_SESSIONS} pages={STORY_PAGES} onNavigate={noop} />
    </Box>
  ),
};
export const DocsHome = {
  ...page,
  name: "Documentation home",
  render: () => <DocsHomeView page={STORY_DOCS_HOME} pages={STORY_PAGES} />,
};
export const DocsPage = {
  ...page,
  name: "Documentation article",
  render: () => <DocsPageView page={STORY_SESSIONS} document={STORY_DOCUMENT} />,
};
const article = {
  ...page,
  args: { ...page.args, longTitle: false },
  controls: { ...pageSize, longTitle: { type: "boolean", label: "Long title" } },
};
export const BlogIndex = {
  ...article,
  name: "Blog index",
  render: ({ longTitle }: { longTitle: boolean }) => (
    <BlogIndexView
      page={STORY_BLOG_HOME}
      pages={
        longTitle
          ? [{ ...STORY_POST, label: "In the future, your users will be part of the development team." }]
          : STORY_PAGES
      }
    />
  ),
};
export const PostHeader = {
  ...article,
  name: "Blog post",
  description: "Choose the multi-section article and widen the frame to the xl breakpoint to see the page outline.",
  args: { ...article.args, outline: false },
  controls: { ...article.controls, outline: { type: "boolean", label: "Multi-section article" } },
  render: ({ longTitle, outline }: { longTitle: boolean; outline: boolean }) => (
    <PostView
      page={longTitle ? { ...STORY_POST, label: "Prompt Studio 0.39: tools that stay in sync" } : STORY_POST}
      document={outline ? STORY_POST_OUTLINE_DOCUMENT : STORY_POST_DOCUMENT}
    />
  ),
};
export const ReleaseAlphaNotice = {
  ...page,
  name: "Release notice",
  render: () => (
    <PostView
      page={{ ...STORY_POST, label: "Prompt Studio 0.39", category: "release" }}
      document={STORY_POST_DOCUMENT}
    />
  ),
};
