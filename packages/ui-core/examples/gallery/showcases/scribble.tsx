import {
  Button,
  EmptyState,
  Input,
  NavigationTree,
  ReorderableTabs,
  SearchField,
  type TabDropPoint,
} from "@pstdio/ui-core/components";
import { createResourceReferenceBehavior, RichTextEditor, slashCommandBehavior } from "@pstdio/ui-core/rich-text";
import {
  type DockPosition,
  Panel,
  Workbench,
  WorkbenchIconButton,
  WorkbenchLiveView,
  WorkbenchScroll,
  type WorkbenchTabDestination,
  WorkbenchToolbar,
  WorkbenchViewOutlet,
  WorkbenchViews,
  workbenchTabDestination,
} from "@pstdio/ui-core/workbench";
import { BookOpen, FileText, FolderOpen, LayoutTemplate, type LucideProps, NotebookPen, Plus } from "lucide-react";
import { forwardRef, useLayoutEffect, useRef, useState } from "react";
import { useMovedTabFocus } from "../workbench/use-moved-tab-focus";
import { usePaneIcons } from "../workbench/use-pane-icons";
import {
  closeResource,
  openResource,
  openResourceAsMainTab,
  type Pane as PaneId,
  type WorkbenchLayout,
} from "../workbench/workbench-model";
import { scribbleDocuments } from "./scribble-data";

const notes = scribbleDocuments.map((doc, i) => ({
  id: doc.id,
  title: doc.title,
  book: i < 2 ? "Studio" : "Personal",
  body: [
    doc.intro,
    ...doc.sections.map((s) => `## ${s.title}\n\n${s.body}`),
    "## Next steps",
    doc.tasks.map((t) => `- ${t}`).join("\n"),
    ...(i === 0 ? ["See [Field notes](#note/field-notes) for the research behind this plan."] : []),
  ].join("\n\n"),
}));
type Note = (typeof notes)[number];
const ReadingDeskIcon = forwardRef<SVGSVGElement, LucideProps>((props, ref) => {
  const { side: Icon } = usePaneIcons();
  return <Icon {...props} ref={ref} />;
});
const first = notes[0].id;
const initial: WorkbenchLayout = {
  panes: {
    main: { tabs: [first], active: first },
    side: { tabs: [], active: null },
    bottom: { tabs: [], active: null },
  },
  visible: { side: false, bottom: false },
  cursor: 0,
  history: [first],
};
const books = ["Studio", "Personal"] as const;
const NoteEditor = ({
  note,
  docs,
  onEdit,
  onOpen,
}: {
  note: Note;
  docs: Note[];
  onEdit: (change: Partial<Note>) => void;
  onOpen: (id: string) => void;
}) => {
  const notebook = useRef(docs);
  useLayoutEffect(() => {
    notebook.current = docs;
  }, [docs]);
  const [references] = useState(() =>
    createResourceReferenceBehavior((query) =>
      notebook.current
        .filter((n) => n.id !== note.id && n.title.toLowerCase().includes(query.toLowerCase()))
        .map((n) => ({ label: n.title, href: `#note/${n.id}` })),
    ),
  );
  const linked = docs.filter((n) => note.body.includes(`](#note/${n.id})`));
  const backlinks = docs.filter((n) => n.id !== note.id && n.body.includes(`](#note/${note.id})`));
  const [renaming, rename] = useState(false);
  return (
    <WorkbenchScroll label={note.title}>
      <article className="notebook-page">
        <div className="notebook-rule">
          <BookOpen size={15} />
          <span>{note.book} notebook</span>
        </div>
        {renaming ? (
          <Input
            aria-label="Note title"
            autoFocus
            value={note.title}
            onChange={(e) => onEdit({ title: e.target.value })}
            onBlur={() => {
              if (!note.title.trim()) onEdit({ title: "Untitled note" });
              rename(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
            }}
          />
        ) : (
          <h1>
            <Button
              className="notebook-title-trigger"
              data-variant="ghost"
              title="Rename note"
              onClick={() => rename(true)}
            >
              {note.title}
            </Button>
          </h1>
        )}
        <RichTextEditor
          label={`Edit ${note.title}`}
          value={note.body}
          onChange={(body) => onEdit({ body })}
          behaviors={[slashCommandBehavior, references]}
        />
        {(
          [
            ["Linked notes", linked],
            ["Linked from", backlinks],
          ] as const
        ).map(
          ([label, links]) =>
            links.length > 0 && (
              <nav className="notebook-links" aria-label={label} key={label}>
                <span>{label}</span>
                {links.map((n) => (
                  <Button key={n.id} data-variant="ghost" onClick={() => onOpen(n.id)}>
                    {n.title}
                  </Button>
                ))}
              </nav>
            ),
        )}
      </article>
    </WorkbenchScroll>
  );
};

export const ScribbleApp = () => {
  const [docs, save] = useState(notes);
  const [layout, setLayout] = useState(initial);
  const [currentPane, setCurrentPane] = useState<PaneId>("main");
  const [search, filter] = useState("");
  const [expanded, expand] = useState<string[]>([...books]);
  const [edge, setEdge] = useState<DockPosition>("right");
  const [drop, preview] = useState<WorkbenchTabDestination & { id: string; source: PaneId }>();
  const root = useRef<HTMLDivElement>(null);
  const focusTab = useMovedTabFocus(root);
  const move = (id: string, pane: PaneId, before?: string) => {
    focusTab.current = { id, pane };
    goto(id, pane, before);
  };
  const goto = (id: string, pane: PaneId = "main", before?: string) => {
    setCurrentPane(pane);
    setLayout((s) =>
      pane === "main" && !s.panes.main.tabs.length
        ? openResourceAsMainTab(s, id)
        : openResource(s, id, pane, true, before),
    );
  };
  const openNote = (id: string) => goto(id, layout.panes.side.tabs.includes(id) ? "side" : "main");
  const showSide = (visible: boolean) => setLayout((s) => ({ ...s, visible: { ...s.visible, side: visible } }));
  const create = (pane: PaneId) => {
    const id = crypto.randomUUID();
    const title = `Untitled note ${docs.length - notes.length + 1}`;
    save((all) => [...all, { id, title, book: "Studio", body: "" }]);
    filter("");
    expand((values) => [...new Set([...values, "Studio"])]);
    goto(id, pane);
  };
  const perBook = books
    .map((book) => ({
      value: book,
      label: book,
      icon: <FolderOpen aria-hidden="true" />,
      children: docs
        .filter((note) => note.book === book && note.title.toLowerCase().includes(search.toLowerCase()))
        .map((note) => ({ value: note.id, label: note.title, icon: <FileText aria-hidden="true" /> })),
    }))
    .filter(({ children }) => children.length > 0);
  const pane = (id: "main" | "side") => {
    const placement = layout.panes[id];
    const other = id === "main" ? "side" : "main";
    const tabs = placement.tabs.map((key) => ({
      id: key,
      title: docs.find((n) => n.id === key)!.title || "Untitled note",
      icon: <FileText size={13} />,
      content: <WorkbenchViewOutlet id={key} />,
    }));
    const target = (point: TabDropPoint | null) => workbenchTabDestination(root.current, point, id);
    const arriving = drop?.pane === id && drop.source !== id ? docs.find((doc) => doc.id === drop.id) : undefined;
    return (
      <Panel
        tabRegion={id}
        activeTab={placement.active}
        onFocusCapture={() => setCurrentPane(id)}
        aria-label={id === "main" ? "Main panel" : "Side panel"}
      >
        <ReorderableTabs
          label={`${id} documents`}
          value={placement.active}
          tabs={tabs}
          onValueChange={(v) => v && goto(v, id)}
          onReorder={(ordered) =>
            setLayout((s) => ({
              ...s,
              panes: { ...s.panes, [id]: { ...s.panes[id], tabs: ordered.map((t) => t.id) } },
            }))
          }
          focusWhenEmpty={() =>
            root.current?.querySelector<HTMLButtonElement>('[data-workbench-pane="main"] [aria-label="New note"]') ??
            null
          }
          onClose={(key) => setLayout((s) => closeResource(s, key, id))}
          getContextActions={(key) => [
            {
              icon: other === "main" ? LayoutTemplate : ReadingDeskIcon,
              label: `Move to ${other} panel`,
              run: () => move(key, other),
            },
          ]}
          onDragOutside={(key, point) => {
            const next = target(point);
            preview(next && { ...next, id: key, source: id });
          }}
          incoming={
            arriving && {
              tab: { id: arriving.id, title: arriving.title || "Untitled note", icon: <FileText size={13} /> },
              index: drop?.insertionIndex,
            }
          }
          outgoingId={drop?.source === id && drop.pane !== id ? drop.id : undefined}
          onDropOutside={(key, point) => {
            const to = target(point);
            if (!to) return;
            if (to.edge) setEdge(to.edge);
            move(key, to.pane, to.before);
          }}
          actions={
            <>
              <WorkbenchIconButton aria-label="New note" onClick={() => create(id)}>
                <Plus aria-hidden="true" />
              </WorkbenchIconButton>
              {id === "main" && (
                <div className="notebook-desk-action">
                  <WorkbenchIconButton
                    aria-label="Reading desk"
                    aria-pressed={layout.visible.side}
                    onClick={() => showSide(!layout.visible.side)}
                  >
                    <ReadingDeskIcon aria-hidden="true" />
                  </WorkbenchIconButton>
                </div>
              )}
            </>
          }
          empty={
            <EmptyState>
              <Button onClick={() => create(id)}>Create a note</Button>
            </EmptyState>
          }
        />
      </Panel>
    );
  };
  return (
    <WorkbenchViews>
      <div className="notebook-workspace" ref={root}>
        <Workbench
          label="Scribble workbench"
          main={pane("main")}
          tabDrop={drop}
          navigation={{
            label: "Notebooks",
            size: 205,
            minSize: 145,
            maxSize: 320,
            content: (
              <Panel
                navigation
                aria-label="Notebook navigation"
                header={
                  <div className="notebook-nav-header">
                    <WorkbenchToolbar>
                      <NotebookPen aria-hidden="true" />
                      <h2>Notebooks</h2>
                    </WorkbenchToolbar>
                    <SearchField
                      label="Find a note"
                      value={search}
                      onChange={(value) => {
                        filter(value);
                        if (value) expand([...books]);
                      }}
                    />
                  </div>
                }
              >
                <WorkbenchScroll label="Notebook list">
                  {perBook.length ? (
                    <NavigationTree
                      label="Notebooks"
                      items={perBook}
                      value={layout.panes[currentPane === "side" && !layout.visible.side ? "main" : currentPane].active}
                      expanded={expanded}
                      onExpandedChange={expand}
                      onSelect={(id) => {
                        if (docs.some((note) => note.id === id)) openNote(id);
                      }}
                    />
                  ) : (
                    <EmptyState>No matching notes</EmptyState>
                  )}
                </WorkbenchScroll>
              </Panel>
            ),
          }}
          side={{
            label: "Side panel",
            visible: layout.visible.side,
            onVisibleChange: showSide,
            tabCount: layout.panes.side.tabs.length,
            position: edge,
            onPositionChange: setEdge,
            size: 340,
            minSize: 235,
            content: pane("side"),
          }}
        />
        {docs
          .filter((n) => layout.panes.main.tabs.includes(n.id) || layout.panes.side.tabs.includes(n.id))
          .map((note) => (
            <WorkbenchLiveView key={note.id} id={note.id}>
              <NoteEditor
                note={note}
                docs={docs}
                onOpen={openNote}
                onEdit={(change) => save((all) => all.map((n) => (n.id === note.id ? { ...n, ...change } : n)))}
              />
            </WorkbenchLiveView>
          ))}
      </div>
    </WorkbenchViews>
  );
};
