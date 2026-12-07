import type { ExtensionViewRenderContext, NavigationTarget, TreeNode } from "@pstdio/sdk/extensions";
import type { Skill } from "@pstdio/sdk/resources";
import { Button } from "@ui-sdk/react/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { Tree, TreeGroup, TreeItem, TreeItemIndicator, TreeItemLabel } from "@ui-sdk/react/tree";
import { ChevronDown, File, FileCode, FileCog, FileImage, FileJson, FileText, Folder } from "lucide-react";
import { useEffect, useState } from "react";
import { selectedSkillFile, skillFiles, skillInfo } from "./skill-content";

interface SkillMenuProps {
  skill: Skill;
  path: unknown;
  navigation: { open(target: NavigationTarget): Promise<void> };
  t: ExtensionViewRenderContext["t"];
}

const ancestorIds = (path?: string) =>
  path
    ?.split("/")
    .slice(0, -1)
    .map((_, index, parts) => `dir:${parts.slice(0, index + 1).join("/")}`) ?? [];

const fileIcon = (fileName: string) => {
  const extension = fileName.split(".").at(-1)?.toLowerCase() ?? "";
  if (["md", "txt", "rst", "org", "pdf"].includes(extension)) return FileText;
  if (["json", "jsonl", "ndjson"].includes(extension)) return FileJson;
  if (["yaml", "yml", "toml", "ini", "conf"].includes(extension)) return FileCog;
  if (["svg", "png", "jpg", "jpeg", "gif", "webp"].includes(extension)) return FileImage;
  if (["ts", "tsx", "js", "jsx", "sh", "py", "css", "html", "go", "rs", "rb"].includes(extension)) return FileCode;
  return File;
};

const SkillTreeRow = ({ item }: { item: TreeNode }) => {
  const Icon = item.fileName ? fileIcon(item.fileName) : Folder;
  return (
    <TreeItem value={item.id} branch={Boolean(item.children)}>
      <TreeItemLabel>
        {item.children ? (
          <TreeItemIndicator>
            <ChevronDown size={12} aria-hidden />
          </TreeItemIndicator>
        ) : null}
        <Icon size={16} aria-hidden />
        <span>{String(item.label)}</span>
      </TreeItemLabel>
      {item.children ? (
        <TreeGroup>
          {item.children.map((child) => (
            <SkillTreeRow key={child.id} item={child} />
          ))}
        </TreeGroup>
      ) : null}
    </TreeItem>
  );
};

export const SkillMenu = (props: SkillMenuProps) => {
  const { skill, path, navigation, t } = props;
  const selectedPath = selectedSkillFile(skill, path)?.path;
  const [expanded, setExpanded] = useState(() => ancestorIds(selectedPath));
  const [error, setError] = useState<unknown>();
  useEffect(() => {
    setExpanded((current) => [...new Set([...current, ...ancestorIds(selectedPath)])]);
  }, [selectedPath]);
  const target = (file: string): NavigationTarget => ({
    kind: "page",
    page: { kind: "page", extensionId: "pstdio.pstdio-skill-browser", id: "skill" },
    resource: {
      type: "skill",
      id: skill.id,
      label: skill.title || skill.name,
      projectId: skill.project_id,
      extensionId: "pstdio.pstdio-skill-browser",
    },
    params: { file },
  });
  const open = async (target: NavigationTarget) => {
    setError(undefined);
    try {
      await navigation.open(target);
    } catch (error) {
      setError(error);
    }
  };
  const info = skillInfo(skill, t);
  const tree = skillFiles(skill, selectedPath, target);
  const filesLabel = t("skill.files", "Files");
  return (
    <ScrollArea className="skill-browser-scroll">
      <ScrollAreaViewport>
        <ScrollAreaContent className="skill-browser-menu">
          <Collapsible defaultOpen>
            <CollapsibleTrigger className="skill-section-trigger">
              <ChevronDown size={14} aria-hidden />
              {info.title}
            </CollapsibleTrigger>
            <CollapsiblePanel>
              <dl className="skill-browser-info">
                {info.params.map((entry) => (
                  <div key={entry.id}>
                    <dt>{entry.name}</dt>
                    <dd>{entry.defaultValue}</dd>
                  </div>
                ))}
              </dl>
            </CollapsiblePanel>
          </Collapsible>
          {error ? (
            <div className="skill-browser-error">
              <p role="alert">{String(error)}</p>
              <Button data-variant="ghost" data-size="sm" onClick={() => setError(undefined)}>
                {t("actions.dismiss", "Dismiss")}
              </Button>
            </div>
          ) : null}
          <Collapsible defaultOpen>
            <CollapsibleTrigger className="skill-section-trigger">
              <ChevronDown size={14} aria-hidden />
              {filesLabel}
            </CollapsibleTrigger>
            <CollapsiblePanel keepMounted>
              <Tree
                aria-label={filesLabel}
                current={selectedPath ?? null}
                value={selectedPath ?? null}
                expanded={expanded}
                onExpandedChange={setExpanded}
                onAction={(file) => {
                  if (skill.files.some((item) => item.path === file)) return open(target(file));
                }}
              >
                {tree.map((item) => (
                  <SkillTreeRow key={item.id} item={item} />
                ))}
              </Tree>
            </CollapsiblePanel>
          </Collapsible>
        </ScrollAreaContent>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar orientation="vertical">
        <ScrollAreaThumb />
      </ScrollAreaScrollbar>
    </ScrollArea>
  );
};
