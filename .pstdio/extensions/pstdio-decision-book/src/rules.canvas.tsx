import { Ideas as IdeasPreview } from "./decisions.examples";
import "@pstdio/ui/style.css";
import { Icon, Stack } from "@chakra-ui/react";
import { ChakraProvider, psTheme, ResourceBadge, resolveIconComponent } from "@pstdio/ui";
import { useState } from "react";
import { DecisionBoard } from "./decision-board";
import { canonicalDecisions } from "./decision-list";
import { type Chapter, chapterReference } from "./model";
import { bookFixture } from "./model.fixture";
import { resourceSpecs } from "./resource-catalog";

export default { title: "Extensions/Decision Book/Overview", fullscreen: true };
export function Documentation() {
  const book = bookFixture();
  book.rules[0] = {
    ...book.rules[0],
    title:
      "Preserve user work when a very long requirement title needs to fit within a narrow rule tree without widening the panel",
    acceptance: [
      { statement: "Saved work remains accessible after reopening the project.", tests: [] },
      { statement: "An interrupted save preserves the previous complete version.", tests: [] },
    ],
  };
  book.rules = book.rules.map((rule) => ({ ...rule, section: "" }));
  const [selected, setSelected] = useState(book.rules[0].ref);
  const items = canonicalDecisions("demo", book.chapters, book.rules);
  return (
    <ChakraProvider value={psTheme}>
      <Stack h="100dvh" minH="0" bg="bg" color="fg">
        <DecisionBoard
          rules={book.rules}
          items={items}
          record={items.find((item) => item.id === selected)}
          onRule={setSelected}
          busy={false}
          inspect={async () => ""}
          capture={async () => items[0]}
          change={async () => {}}
        />
      </Stack>
    </ChakraProvider>
  );
}

export function Resources() {
  const chapters: Chapter[] = [
    { id: 1, title: "Workspaces", group: "Core" },
    { id: 16, title: "Planner", group: "Extensions" },
  ];
  return (
    <ChakraProvider value={psTheme}>
      <Stack p="lg" gap="md">
        {chapters.map((chapter) => (
          <ResourceBadge
            key={chapter.id}
            fileName={`${chapterReference(chapter)} ${chapter.title}`}
            icon={<Icon as={resolveIconComponent("library")} />}
          />
        ))}
        {resourceSpecs.map((spec) => (
          <ResourceBadge key={spec.id} fileName={spec.label} icon={<Icon as={resolveIconComponent(spec.icon)} />} />
        ))}
      </Stack>
    </ChakraProvider>
  );
}

export const Ideas = { name: "Ideas", fullscreen: true, render: () => <IdeasPreview /> };
