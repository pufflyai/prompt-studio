import { defineView, l10n, packageAsset, viewDataEvents } from "@pstdio/sdk/extensions";
import { File, Include, Panel, Tree } from "@pstdio/sdk/extensions/components";
import { readSkill, selectedSkillFile } from "./skill-content";
import { skillNavigation } from "./skill-navigation";
import { skillPageRef } from "./skill-ref";

export const title = l10n("skills.title", "Skills");
export const refreshEvents = [viewDataEvents.extensionCatalogChanged, viewDataEvents.resourcesChanged];

export const details = defineView({
  id: "skill-details",
  title: l10n("skill.details", "Skill details"),
  icon: "info",
  body: {
    kind: "webview",
    entry: packageAsset("./view.tsx", import.meta.url),
    capabilities: ["commands.query", "navigation.open"],
  },
});
export const viewer = defineView({
  id: "skill",
  title,
  icon: "sparkles",
  body: {
    kind: "composed",
    render: () => (
      <>
        <File
          refreshEvents={refreshEvents}
          load={async (ctx, { renderer }) => {
            const item = await readSkill(ctx, renderer.resource?.id);
            const file = item && selectedSkillFile(item, renderer.pageParams?.file);
            if (!file) return { emptyState: { title: "No skill content" } };
            return { fileName: file.path, filePath: file.path, content: file.content, editable: false };
          }}
        />
        <Panel id="skill-details" side="right">
          <Include view={details} />
        </Panel>
      </>
    ),
  },
});
export const list = defineView({
  id: "skill-list",
  title,
  body: {
    kind: "composed",
    render: () => (
      <Tree
        refreshEvents={refreshEvents}
        body={async (ctx) => {
          const [items, catalog] = await Promise.all([ctx.skills?.list(), ctx.extensions?.list()]);
          return skillNavigation(items ?? [], catalog?.extensions ?? [], (item) => {
            const resource = {
              type: "skill",
              id: item.id,
              label: item.title || item.name,
              extensionId: ctx.extensionId,
              projectId: ctx.projectId,
            };
            return { resource, target: { kind: "page", page: skillPageRef, resource } };
          });
        }}
      />
    ),
  },
});
