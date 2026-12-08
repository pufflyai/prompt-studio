import { type NavigationItem, NavigationTree } from "@pstdio/ui-core/components";
import { WorkbenchNavigation } from "@pstdio/ui-core/workbench";
import {
  ArrowDown,
  ArrowUp,
  CircleHelp,
  Files,
  FolderInput,
  FolderPlus,
  Home,
  MessageSquare,
  NotebookPen,
  PanelsTopLeft,
  Puzzle,
  Search,
  Settings,
  Ungroup,
} from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import {
  findPage,
  itemsAt,
  movePage,
  type NavigationLayout,
  type NavigationSection,
  sections,
  updateOrder,
} from "./navigation-layout";

const pages: Record<string, NavigationItem> = {
  search: { value: "search", label: "Search", icon: <Search aria-hidden="true" /> },
  extensions: { value: "extensions", label: "Extensions", icon: <Puzzle aria-hidden="true" /> },
  home: { value: "home", label: "Home", icon: <Home aria-hidden="true" /> },
  notes: { value: "notes", label: "Notes", icon: <NotebookPen aria-hidden="true" /> },
  sessions: { value: "sessions", label: "Sessions", icon: <MessageSquare aria-hidden="true" /> },
  files: { value: "files", label: "Files", icon: <Files aria-hidden="true" /> },
  workspace: { value: "workspace", label: "Workspaces", icon: <PanelsTopLeft aria-hidden="true" /> },
  help: { value: "help", label: "Help", icon: <CircleHelp aria-hidden="true" /> },
  settings: { value: "settings", label: "Settings", icon: <Settings aria-hidden="true" /> },
};

const initial: NavigationLayout = {
  sections: {
    header: ["search", "home"],
    middle: ["notes", "sessions", "files", "workspace"],
    footer: ["extensions", "help", "settings"],
  },
  groups: {},
};
const labels = { header: "Project shortcuts", middle: "Project pages", footer: "Project tools" };

const navigationTarget = (x: number, y: number) => {
  const hit = document.elementFromPoint(x, y);
  const targetSection = hit?.closest<HTMLElement>("[data-navigation-section]");
  if (targetSection?.dataset.subnavigation === "active") return;
  const band = sections.find((candidate) => candidate === targetSection?.dataset.navigationSection);
  if (!band) return;
  const target = hit?.closest<HTMLElement>("[data-navigation-value]");
  const label = target?.querySelector(':scope > [data-slot="tree-label"]')?.getBoundingClientRect();
  const relative = label ? (y - label.top) / label.height : 1;
  const row = target ?? targetSection?.querySelector<HTMLElement>('[role="tree"]');
  return row ? { band, anchor: target?.dataset.navigationValue, relative, row } : undefined;
};

export type ProjectSection = "home" | "resources" | "files" | "workspace" | "settings" | "extensions";
interface ProjectNavigationProps {
  section: ProjectSection;
  standaloneResource: string | null;
  onHome: () => void;
  onChat: () => void;
  onFiles: () => void;
  onWorkspace: () => void;
  onSettings: () => void;
  onExtensions: () => void;
  onBrowse: () => void;
  onHelp: () => void;
  children: ReactNode;
}

export const ProjectNavigation = (props: ProjectNavigationProps) => {
  const {
    section,
    standaloneResource,
    onHome,
    onChat,
    onFiles,
    onWorkspace,
    onSettings,
    onExtensions,
    onBrowse,
    onHelp,
    children,
  } = props;
  const [navigation, setNavigation] = useState<{ resource: string | null; open?: boolean }>({
    resource: standaloneResource,
  });
  if (navigation.resource !== standaloneResource) {
    setNavigation({ resource: standaloneResource, open: navigation.open === true ? true : undefined });
  }
  const detailOpen = navigation.open ?? Boolean(standaloneResource);
  const setDetailOpen = (open: boolean) => setNavigation({ resource: standaloneResource, open });
  const openPage = (open: () => void) => {
    setDetailOpen(false);
    open();
  };
  const actions: Record<string, () => void> = {
    search: onBrowse,
    extensions: () => openPage(onExtensions),
    home: () => openPage(onHome),
    notes: () => setDetailOpen(true),
    sessions: onChat,
    files: () => openPage(onFiles),
    workspace: () => openPage(onWorkspace),
    help: onHelp,
    settings: () => openPage(onSettings),
  };
  const [layout, setLayout] = useState(initial);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [grouping, setGrouping] = useState<{ key: string; id: string }>();
  const focus = useRef<string>(null);
  const groupId = useRef(0);
  useLayoutEffect(() => {
    if (!focus.current || grouping) return;
    document
      .querySelector<HTMLElement>(
        `[aria-label="Project navigation"] [data-navigation-value="${CSS.escape(focus.current)}"]`,
      )
      ?.focus({ preventScroll: true });
    focus.current = null;
  });

  const openGroup = (key: string) => setExpanded((current) => (current.includes(key) ? current : [...current, key]));
  const move = (key: string, band: NavigationSection, parent?: string, anchor?: string, after?: boolean) => {
    focus.current = key;
    if (parent) openGroup(parent);
    setLayout((current) => movePage(current, key, { section: band, parent }, anchor, after));
  };
  const makeGroup = ({ key, id }: NonNullable<typeof grouping>, label: string) => {
    if (!label) return;
    const source = findPage(layout, key);
    if (!source) return;
    const removed = updateOrder(
      layout,
      source,
      itemsAt(layout, source).filter((item) => item !== key),
    );
    const roots = layout.sections[source.section].map((item) => (item === key ? id : item));
    if (source.parent) roots.splice(roots.indexOf(source.parent) + 1, 0, id);
    setLayout(
      updateOrder(
        { ...removed, groups: { ...removed.groups, [id]: { label, items: [key] } } },
        { section: source.section },
        roots,
      ),
    );
    focus.current = id;
    openGroup(id);
    setGrouping(undefined);
  };
  const ungroup = (key: string, band: NavigationSection) => {
    const groups = { ...layout.groups };
    const children = groups[key].items;
    delete groups[key];
    focus.current = children[0];
    setLayout(
      updateOrder(
        { ...layout, groups },
        { section: band },
        layout.sections[band].flatMap((item) => (item === key ? children : [item])),
      ),
    );
  };

  const resolveDropItem = (key: string, { x, y }: { x: number; y: number }) => {
    const target = navigationTarget(x, y);
    const source = findPage(layout, key);
    if (!target || !source || target.anchor === key) return;
    const { band, anchor, relative, row } = target;
    const group = anchor && layout.groups[anchor];
    if (group && !layout.groups[key] && relative > 0.25 && relative < 0.75) {
      return { target: row, placement: "inside" as const, commit: () => move(key, band, anchor) };
    }
    const parent = anchor ? findPage(layout, anchor)?.parent : undefined;
    if (source.section === band && source.parent === parent) return;
    if (parent && layout.groups[key]) return;
    const after = relative > 0.5;
    const edge = after ? "after" : "before";
    return {
      target: row,
      placement: anchor ? edge : "end",
      commit: () => move(key, band, parent, anchor, after),
    } as const;
  };

  const item = (key: string, band: NavigationSection): NavigationItem => {
    const group = layout.groups[key];
    const parent = findPage(layout, key)?.parent;
    const menu: NonNullable<NavigationItem["actions"]> = sections
      .filter((target) => target !== band || parent)
      .map((target) => ({
        label: target === "middle" ? "Move to pages" : `Move to ${target}`,
        icon: target === "header" ? ArrowUp : ArrowDown,
        run: () => move(key, target),
      }));
    if (group) {
      menu.push({ label: "Ungroup", icon: Ungroup, run: () => ungroup(key, band) });
      return { value: key, label: group.label, children: group.items.map((child) => item(child, band)), actions: menu };
    }
    for (const [id, destination] of Object.entries(layout.groups)) {
      if (id === parent) continue;
      const position = findPage(layout, id);
      if (position)
        menu.push({
          label: `Move to group ${destination.label}`,
          icon: FolderInput,
          run: () => move(key, position.section, id),
        });
    }
    menu.push({
      label: "New group",
      icon: FolderPlus,
      run: () => requestAnimationFrame(() => setGrouping({ key, id: `group-${++groupId.current}` })),
    });
    return { ...pages[key], actions: menu };
  };

  const treeItems = (band: NavigationSection) => {
    const rows = layout.sections[band].map((key) => item(key, band));
    const source = grouping && findPage(layout, grouping.key);
    if (!grouping || source?.section !== band) return rows;
    const index = rows.findIndex(({ value }) => value === (source.parent ?? grouping.key));
    rows.splice(index + 1, 0, {
      value: grouping.id,
      label: "New group",
      icon: <FolderPlus aria-hidden="true" />,
      editing: {
        label: "Group name",
        value: "New group",
        validate: (label) =>
          Object.values(layout.groups).some((group) => group.label.toLocaleLowerCase() === label.toLocaleLowerCase())
            ? "A group with this name already exists."
            : undefined,
        onConfirm: (label) => makeGroup(grouping, label),
        onCancel: (restore) => {
          if (restore) focus.current = grouping.key;
          setGrouping(undefined);
        },
      },
    });
    return rows;
  };

  const tree = (band: NavigationSection) => (
    <NavigationTree
      label={labels[band]}
      items={treeItems(band)}
      value={section}
      expanded={expanded}
      onExpandedChange={(next) => {
        const unrelated = expanded.filter((key) => findPage(layout, key)?.section !== band);
        setExpanded([...unrelated, ...next]);
      }}
      onSelect={(key) => actions[key]?.()}
      onReorder={(order, parent) => setLayout((current) => updateOrder(current, { section: band, parent }, order))}
      resolveDropItem={grouping ? undefined : resolveDropItem}
      reorderable={!grouping}
      flat
    />
  );

  return (
    <WorkbenchNavigation
      label="Project navigation"
      backLabel="Back to project"
      detailLabel="Resources navigation"
      returnTo="notes"
      detailOpen={detailOpen}
      onBack={() => setDetailOpen(false)}
      header={tree("header")}
      primary={tree("middle")}
      detail={children}
      footer={tree("footer")}
    />
  );
};
