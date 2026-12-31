import type { WorkspaceFileEntry } from "@pstdio/sdk/api";
import {
  contributionRefId,
  defineView,
  workspacePages as legacyPages,
  type RendererContext,
  type TreeNode,
  workbenchCommands,
  workbenchResourceKinds,
  workspaceViews,
} from "@pstdio/sdk/extensions";
import { File, Include, Panel, Tree } from "@pstdio/sdk/extensions/components";
import { refreshEvents } from "./events";
import { loadSelectedAncestors } from "./file-selection";
import { publish, requireWorkspace } from "./files";
import { filePath, joinPath, parentPath, workspaceTarget } from "./model";
import { workspaceFileDocument, workspacePages } from "./refs";
import { createAction, fileActions } from "./row-actions";

const fileNode = (
  workspace: Awaited<ReturnType<typeof requireWorkspace>>,
  projectId: string,
  entry: WorkspaceFileEntry,
  renderer: RendererContext,
) => {
  const writable = workspace.capabilities?.files === "write";
  const directory = entry.type === "directory";
  const fileTarget = () => {
    const target = workspaceTarget(workspace, projectId, { workspaceFilePath: entry.path });
    if (target.page !== workspacePages.files) return target;
    if (renderer.pageParams?.["workspace-view"] === "folder") return { ...target, page: workspacePages.folder };
    // Chat links use the Workspaces alias. Selection and document switching follow the owning page.
    if (renderer.rendererId === contributionRefId(workspaceViews.tree)) return { ...target, page: legacyPages.files };
    return target;
  };
  return {
    id: entry.path,
    label: entry.name,
    tooltip: entry.path,
    rowVariant: "file" as const,
    tone: entry.git_ignored ? ("muted" as const) : undefined,
    ...(directory ? { icon: "folder", collapsible: true } : { fileName: entry.name, target: fileTarget() }),
    selected: entry.path === filePath(renderer.resource),
    contextMenuActions: fileActions(entry, writable, workspace.rootPath),
    canDrag: writable,
    canDrop: writable,
    metadata: { path: entry.path, type: entry.type },
  };
};
// Search matches whole paths. Let each matching folder own its descendants through
// the normal lazy child loader, so expanding it never mounts a second row for a path.
const searchRoots = (entries: WorkspaceFileEntry[]) => {
  const folders = new Set(entries.filter((entry) => entry.type === "directory").map((entry) => entry.path));
  return entries.filter(({ path }) => {
    for (let parent = parentPath(path); parent; parent = parentPath(parent)) {
      if (folders.has(parent)) return false;
    }
    return true;
  });
};

export const filesTree = defineView({
  id: "file-tree",
  title: "Files",
  icon: "files",
  body: {
    kind: "composed",
    render: () => (
      <Tree
        resourceKind={workbenchResourceKinds.workspace}
        searchable
        searchPlaceholder="Search files"
        refreshEvents={refreshEvents}
        body={async (ctx, { renderer, filter }) => {
          const workspace = await requireWorkspace(ctx, renderer.resource);
          if (
            !workspace.rootPath ||
            workspace.providerState !== "ready" ||
            workspace.initializing ||
            workspace.setupError ||
            workspace.capabilities?.files === "none"
          )
            return [
              {
                id: "files",
                nodes:
                  workspace.isDefault && !workspace.rootPath
                    ? [
                        {
                          id: "choose-folder",
                          label: "Choose a folder",
                          icon: "folder-open",
                          target: { kind: "command", target: { command: workbenchCommands.chooseProjectFolder } },
                        },
                      ]
                    : [],
                emptyState: {
                  title: workspace.setupError ?? "Files unavailable",
                  description: "Files require a ready workspace with file access.",
                },
              },
            ];
          const result = await ctx.workspaces.listFiles(workspace.id, { query: filter, limit: 500 });
          const entries = filter ? searchRoots(result.entries) : result.entries;
          let nodes: TreeNode[] = entries.map((entry) => fileNode(workspace, ctx.project.id, entry, renderer));
          if (!filter)
            nodes = await loadSelectedAncestors(nodes, filePath(renderer.resource), async (path) =>
              (await ctx.workspaces.listFiles(workspace.id, { path, limit: 500 })).entries.map((entry) =>
                fileNode(workspace, ctx.project.id, entry, renderer),
              ),
            );
          if (result.truncated)
            nodes.push({
              id: "workbench:search-truncated",
              label: "More files match. Refine your search.",
              rowVariant: "empty-state",
              disabled: true,
            });
          return [
            {
              id: "files",
              label: "Files",
              collapsible: false,
              actions: workspace.capabilities?.files === "write" ? [createAction(""), createAction("", true)] : [],
              nodes,
            },
          ];
        }}
        loadChildren={async (ctx, { node, renderer }) => {
          const workspace = await requireWorkspace(ctx, renderer.resource);
          return (await ctx.workspaces.listFiles(workspace.id, { path: node.id, limit: 500 })).entries.map((entry) =>
            fileNode(workspace, ctx.project.id, entry, renderer),
          );
        }}
        onMove={async (ctx, { source, target, renderer, position }) => {
          const workspace = await requireWorkspace(ctx, renderer.resource);
          const parent =
            target?.metadata?.type === "directory" && position === "inside" ? target.id : parentPath(target?.id ?? "");
          const destination = joinPath(parent, source.id.split("/").at(-1)!);
          if (destination === source.id) return;
          await ctx.workspaces.moveEntry(workspace.id, source.id, destination);
          await publish(ctx);
          const selected = filePath(renderer.resource);
          if (selected === source.id || selected?.startsWith(`${source.id}/`))
            ctx.navigation.open(
              workspaceTarget(workspace, ctx.project.id, {
                workspaceFilePath: destination + selected.slice(source.id.length),
              }),
            );
        }}
      />
    ),
  },
});
export const fileView = defineView({
  id: "file",
  title: "Files",
  icon: "files",
  body: {
    kind: "composed",
    render: () => (
      <>
        <File
          resourceKind={workbenchResourceKinds.workspace}
          saveMode="manual"
          document={workspaceFileDocument}
          refreshEvents={refreshEvents}
          load={async (ctx, { renderer }) => {
            const workspace = await requireWorkspace(ctx, renderer.resource);
            const path = filePath(renderer.resource);
            if (!path)
              return {
                emptyState: { title: "Select a file", description: "Choose a file from the tree or use Search files." },
              };
            const file = await ctx.workspaces.readFile(workspace.id, path);
            return {
              fileName: file.file_name,
              filePath: path,
              mimeType: file.mime_type,
              content: file.content,
              dataUrl: file.data_url,
              editable: file.editable && workspace.capabilities?.files === "write",
              textRenderer: "monaco",
            };
          }}
          save={async (ctx, { renderer, content }) => {
            const workspace = await requireWorkspace(ctx, renderer.resource);
            const path = filePath(renderer.resource);
            if (!path) throw new Error("Select a file before saving.");
            await ctx.workspaces.writeFile(workspace.id, path, { content });
            await publish(ctx);
          }}
        />
        <Panel id="file-tree" side="left" defaultOpen>
          <Include view={filesTree} />
        </Panel>
      </>
    ),
  },
});
