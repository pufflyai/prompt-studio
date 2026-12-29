import {
  defineExtension,
  defineNavigationItem,
  definePage,
  defineResourceKind,
  defineView,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { File, Include, Kanban, Panel } from "@pstdio/sdk/extensions/components";

const task = defineResourceKind({ id: "zipline-task", label: "Task" });
const pageRef = { kind: "page" as const, id: "zipline-task" };
const tasks = [
  { id: "design", title: "Design the board", status: "todo" },
  { id: "ship", title: "Ship the board", status: "done" },
];
const board = defineView({
  id: "zipline-board",
  title: "Zipline board",
  body: {
    kind: "composed",
    // The parts are written out because the title comes first on these cards. Leave them out for the normal layout.
    render: () => (
      <Kanban
        attributes={[
          {
            id: "status",
            label: "Status",
            type: {
              kind: "enum",
              options: [
                { value: "todo", label: "To do" },
                { value: "done", label: "Done" },
              ],
            },
          },
        ]}
        defaultSettings={{ viewMode: "board", columnGrouping: "status", rowGrouping: "none", displayProperties: [] }}
        query={async () => ({
          rows: tasks.map((item) => ({
            id: item.id,
            title: item.title,
            attributes: { status: item.status },
            resource: { type: task.id, id: item.id, label: item.title },
          })),
        })}
        onRowActivate={(ctx, { row }) => {
          ctx.navigation.open({ kind: "page", page: pageRef, resource: row.resource });
        }}
      >
        <Kanban.Toolbar />
        <Kanban.Content>
          <Kanban.Card>
            <Kanban.Title />
            <Kanban.Heading />
            <Kanban.Properties />
          </Kanban.Card>
        </Kanban.Content>
        <Kanban.Dialog />
      </Kanban>
    ),
  },
});
const taskView = defineView({
  id: "zipline-task",
  title: "Task",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Include view={board} />
        <Panel id="inspector" title="Task inspector" icon="file-text" side="right" defaultOpen>
          <File
            load={async (_ctx, { renderer }) => ({
              fileName: "task.md",
              content: `# ${renderer.resource!.label}\n\nInspect ${renderer.resource!.id}.`,
            })}
          />
        </Panel>
      </>
    ),
  },
});
export const ziplinePage = definePage({
  id: "zipline",
  title: "Zipline",
  path: "zipline",
  mode: workbenchModes.project,
  view: board.ref,
});
const taskPage = definePage({
  id: pageRef.id,
  title: "Task",
  path: "zipline/task",
  mode: workbenchModes.project,
  parent: ziplinePage.ref,
  resource: { kinds: [task.ref] },
  view: taskView.ref,
});
export default defineExtension({
  resourceKinds: [task],
  views: [board, taskView],
  pages: [ziplinePage, taskPage],
  navigationItems: [
    defineNavigationItem({
      id: "zipline",
      label: "Zipline",
      icon: "Columns3",
      owner: workbenchModes.project,
      slot: "content",
      action: { kind: "page", page: ziplinePage.ref },
    }),
  ],
});
