import { Stack, Text } from "@chakra-ui/react";
import type { WebviewHostProps } from "@pstdio/sdk/extensions";
import { AlertMessage, EmptyState, ScrollArea } from "@pstdio/ui";
import { KanbanRendererList } from "@pstdio/ui/kanban-renderer";
import { MarkdownPreview } from "@pstdio/ui/rich-text";
import { useRef } from "react";
import type { BookClient } from "./client";
import { guideLink, linkedMarkdown, sectionId } from "./guide-links";
import type { Guideline } from "./guidelines";
import { openTarget } from "./targets";
import { useGuidelines } from "./use-guidelines";

interface Props {
  client: BookClient;
  hostProps: WebviewHostProps;
}
export function GuidelinesPage({ client, hostProps }: Props) {
  const { guides, error } = useGuidelines(client);
  const { resource, projectId } = hostProps;
  const open = (id: string) => {
    const guide = guides?.find((entry) => entry.id === id);
    if (guide)
      void client.navigation.open(openTarget("guideline", id, `${guide.number} ${guide.title}`, projectId!, !resource));
  };
  const guide = resource && guides?.find((entry) => entry.id === resource.id);
  return (
    <Stack h="100dvh" minH="0" minW="0" gap="0" bg="bg" color="fg">
      {error && (
        <AlertMessage status="error" title="Could not load the guidelines">
          {error}
        </AlertMessage>
      )}
      {!guides && !error && <Text p="lg">Loading guidelines…</Text>}
      {guides && resource && !guide && <EmptyState size="sm" title="This guide no longer exists" />}
      {guide && <Guide key={guide.content} guide={guide} open={open} />}
      {guides && !resource && <GuideList guides={guides} open={open} />}
    </Stack>
  );
}
function GuideList({ guides, open }: { guides: Guideline[]; open: (id: string) => void }) {
  if (!guides.length)
    return (
      <EmptyState
        size="sm"
        title="No guidelines yet"
        description="Add Markdown files such as 0001-mission.md to docs/guidance."
      />
    );
  return (
    <KanbanRendererList
      items={guides.map(({ id, number, title, when }) => ({
        id,
        eyebrow: number,
        title,
        summary: when,
        onClick: () => open(id),
      }))}
    />
  );
}
function Guide({ guide, open }: { guide: Guideline; open: (id: string) => void }) {
  const page = useRef<HTMLDivElement>(null);
  const follow = (href: string) => {
    const link = guideLink(href);
    if (link?.guide && link.guide !== guide.id) return open(link.guide);
    const headings = [...(page.current?.querySelectorAll("h1, h2, h3, h4") ?? [])];
    headings.find((heading) => sectionId(heading.textContent ?? "") === link?.section)?.scrollIntoView();
  };
  return (
    <ScrollArea flex="1" minH="0" contentProps={{ w: "full", minW: "0" }}>
      <Stack ref={page} px="md" py="lg" w="full" maxW="4xl" mx="auto" overflowWrap="anywhere">
        <MarkdownPreview
          defaultState={linkedMarkdown(guide.content)}
          isEditable={false}
          fullWidth
          linkHandler={{ resolveHref: () => null, open: ({ source }) => follow(source) }}
        />
      </Stack>
    </ScrollArea>
  );
}
