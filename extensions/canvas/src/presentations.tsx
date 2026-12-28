import { Tree } from "@pstdio/sdk/extensions/components";
import { buildChanged, buildFiles, readBuild } from "./build-mount";
import { canvasTree } from "./navigation-tree";

export const treePresentation = () => (
  <Tree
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
);
