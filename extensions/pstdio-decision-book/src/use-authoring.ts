import type { WebviewHostProps } from "@pstdio/sdk/extensions";
import type { BookClient } from "./client";
import { resolveRule, ruleLabel } from "./model";
import { resourceSelection } from "./resource-catalog";
import { openTarget, ruleSelectionTarget } from "./targets";
import { useBook } from "./use-book";

export function useAuthoring(client: BookClient, props: WebviewHostProps) {
  const book = useBook(client);
  const { data } = book;
  const { chapter } = resourceSelection(data, props.resource, props.pageParams);
  const resource = props.resource?.id;
  const closeDialog = async () => {
    if (props.presentation === "dialog") await client.placement.close();
  };
  const open = (ref: string) => {
    const rule = resolveRule(data?.rules ?? [], ref);
    if (!rule) return;
    void client.navigation
      .open(
        props.resource?.type !== "rule"
          ? openTarget(
              rule.status === "accepted" ? "decision" : "idea",
              rule.ref,
              `${ruleLabel(rule)} ${rule.title}`,
              props.projectId!,
              props.resource?.type === "decision" || props.resource?.type === "idea",
            )
          : ruleSelectionTarget(
              rule,
              data!.chapters.find((chapter) => chapter.id === rule.chapter)!,
              props.projectId!,
              resolveRule(data!.rules, resource ?? ""),
              props.resource,
            ),
      )
      .then(closeDialog)
      .catch((failure) => book.setError(String(failure)));
  };
  return { ...book, source: props.resource, chapter, open, closeDialog };
}
