import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import { useExampleStore } from "../example-store";
import { scribbleDocumentPage } from "../scribble-refs";
import { documentMarkdown } from "../state-defaults";
import type { ExampleHost } from "../view-context";
import { scribbleStore } from "./scribble-store";

export const scribbleLinkIds = (markdown: string) =>
  [...markdown.matchAll(/\]\(#note\/([^\s)]+)\)/g)].map((match) => match[1]);

export const openScribbleLink = (host: ExampleHost, id: string, label: string) =>
  host.navigate({ kind: "page", page: scribbleDocumentPage, resource: { type: "scribble.document", id, label } });

export const ScribbleLinks = (props: { host: ExampleHost; id: string; content: string }) => {
  const { host, id, content } = props;
  const state = useExampleStore(scribbleStore);
  const linked = scribbleLinkIds(content);
  const groups = [
    { label: "Linked notes", docs: state.documents.filter((doc) => linked.includes(doc.id)) },
    {
      label: "Linked from",
      docs: state.documents.filter(
        (doc) => doc.id !== id && scribbleLinkIds(state.contentById[doc.id] ?? documentMarkdown(doc)).includes(id),
      ),
    },
  ];
  return (
    <Stack gap="md">
      {groups
        .filter((group) => group.docs.length)
        .map((group) => (
          <Stack as="nav" aria-label={group.label} key={group.label} gap="xs">
            <Text color="fg.muted" textStyle="label/XS">
              {group.label}
            </Text>
            <HStack flexWrap="wrap">
              {group.docs.map((doc) => (
                <Button
                  key={doc.id}
                  size="xs"
                  variant="ghost"
                  onClick={() => openScribbleLink(host, doc.id, doc.title)}
                >
                  {doc.title}
                </Button>
              ))}
            </HStack>
          </Stack>
        ))}
    </Stack>
  );
};
