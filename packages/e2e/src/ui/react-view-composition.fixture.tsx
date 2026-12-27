import { Stack } from "@chakra-ui/react";
import type { GuestHost } from "@pstdio/sdk/extensions";
import { composeView, Row } from "@pstdio/sdk/extensions/components";
import { createReactView } from "@pstdio/sdk/extensions/react";
import { ChakraProvider, psTheme, ViewComposition } from "@pstdio/ui";
import { Board } from "@pstdio/ui/kanban-renderer";
import { useState } from "react";

const presentation = composeView(
  "kanban",
  ({ toolbar, content, dialog }) => (
    <>
      {toolbar}
      {content}
      {dialog}
    </>
  ),
  ({ heading, title, properties }) => (
    <>
      <Row>
        {title}
        {heading}
      </Row>
      {properties}
    </>
  ),
);
const entry = createReactView<{ title: string }>(({ props }) => {
  const [actions, setActions] = useState<string[]>([]);
  const record = (action: string) => setActions((current) => [...current, action]);
  return (
    <ChakraProvider value={psTheme}>
      <ViewComposition value={presentation}>
        <Board
          storageKey="composition"
          attributes={[]}
          defaultSettings={{ viewMode: "board", columnGrouping: "none" }}
          rows={[{ id: "1", title: props.title, attributes: {} }]}
          renderCard={(row, body) => (
            <>
              {body}
              <button type="button" onClick={() => record("inspect")}>
                Inspect {row.id}
              </button>
            </>
          )}
          onRowClick={() => record("open")}
        >
          {({ content, dialog }) => (
            <Stack height="100vh" minH="0" gap="0" overflow="hidden">
              <output>{actions.join(",")}</output>
              {content}
              {dialog}
            </Stack>
          )}
        </Board>
      </ViewComposition>
    </ChakraProvider>
  );
});

const host = { onEvent: () => () => {} } as unknown as GuestHost;
const props = { title: "First item" };
void entry.mount(document.getElementById("root")!, host, { get: () => props, subscribe: () => () => {} });
