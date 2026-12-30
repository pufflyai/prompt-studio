import { defineView } from "@pstdio/sdk/extensions";
import { Tree } from "@pstdio/sdk/extensions/components";
import { buildChanged, buildFiles, readBuild } from "./build-mount";
import { canvasTree } from "./navigation-tree";
import { canvasResource } from "./resource";

export const tree = defineView({
  id: "canvases",
  title: "UI Canvas",
  icon: canvasResource.icon,
  body: {
    kind: "composed",
    render: () => (
      <Tree
        // The watcher's first build, and every added, renamed or removed canvas file, changes the list.
        refreshEvents={[buildChanged]}
        body={async (ctx) => {
          const build = await readBuild(buildFiles(ctx));
          return [
            {
              id: "canvases",
              label: "UI Canvas",
              collapsible: false,
              nodes: canvasTree(ctx.projectId, build.status === "ready" ? build.manifest.canvases : []),
            },
          ];
        }}
      />
    ),
  },
});
