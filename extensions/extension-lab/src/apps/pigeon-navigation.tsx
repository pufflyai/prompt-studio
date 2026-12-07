import { Box, Button, IconButton, Input, InputGroup, Text } from "@chakra-ui/react";
import { useExampleStore } from "../example-store";
import { ExampleIcon } from "../icon";
import type { ExampleHost } from "../view-context";
import { BackToProject } from "./back-to-project";
import { pigeonThreads } from "./pigeon-data";
import { pigeonStore } from "./pigeon-state";

export const PigeonNav = () => {
  const state = useExampleStore(pigeonStore);
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        height: "100%",
        paddingInline: "var(--pstdio-space-xl)",
        gap: "var(--pstdio-space-2xl)",
      }}
    >
      <BackToProject />
      <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md, 0.5rem)", flexShrink: "0" }}>
        <Box boxSize="7" borderRadius="md" bg="bg.accent-primary.default" display="grid" placeItems="center">
          <ExampleIcon name="Send" color="fg.button.primary.default" />
        </Box>
        <Text textStyle="heading/S/semibold">Pigeon</Text>
      </div>
      <InputGroup flex="1" maxW="2xl" startElement={<ExampleIcon name="Search" color="fg.muted" />}>
        <Input
          aria-label="Search mail"
          value={state.query}
          onChange={(event) => pigeonStore.setState({ query: event.target.value })}
          size="sm"
          placeholder="Search mail"
        />
      </InputGroup>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "var(--pstdio-space-md, 0.5rem)",
          marginInlineStart: "auto",
        }}
      >
        <IconButton aria-label="Help" disabled size="xs" variant="ghost">
          <ExampleIcon name="CircleQuestionMark" />
        </IconButton>
        <IconButton aria-label="Settings" disabled size="xs" variant="ghost">
          <ExampleIcon name="Settings" />
        </IconButton>
      </div>
    </div>
  );
};

export const Folders = (_props: { host: ExampleHost }) => {
  const state = useExampleStore(pigeonStore);
  const unread = pigeonThreads.filter(
    (thread) => thread.unread && !state.readIds.includes(thread.id) && !state.archivedIds.includes(thread.id),
  ).length;
  const folders = [
    { icon: "Inbox", label: "Inbox", count: unread },
    { icon: "Star", label: "Starred" },
    { icon: "Clock3", label: "Snoozed", disabled: true },
    { icon: "Send", label: "Sent" },
    { icon: "File", label: "Drafts", count: state.draft.body ? 1 : undefined },
    { icon: "Archive", label: "Archive", count: state.archivedIds.length || undefined },
  ];
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        padding: "var(--pstdio-space-lg)",
        gap: "var(--pstdio-space-2xl)",
      }}
    >
      <Button size="sm" alignSelf="flex-start" onClick={() => pigeonStore.setState({ composing: true })}>
        <ExampleIcon name="Pencil" />
        Compose
      </Button>
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xs)" }}>
        {folders.map((folder) => (
          <Button
            key={folder.label}
            variant={state.folder === folder.label ? "subtle" : "ghost"}
            size="sm"
            disabled={folder.disabled}
            justifyContent="flex-start"
            onClick={() => pigeonStore.setState({ folder: folder.label, composing: folder.label === "Drafts" })}
          >
            <ExampleIcon name={folder.icon} />
            {folder.label}
            {folder.count ? (
              <Text ms="auto" textStyle="paragraph/XS/semibold">
                {folder.count}
              </Text>
            ) : null}
          </Button>
        ))}
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "var(--pstdio-space-md, 0.5rem)",
          marginTop: "auto",
          padding: "var(--pstdio-space-lg)",
        }}
      >
        <div
          style={{
            width: "calc(var(--ui-spacing) * 8)",
            height: "calc(var(--ui-spacing) * 8)",
            borderRadius: "9999px",
            backgroundColor: "var(--ui-muted)",
            display: "grid",
            placeItems: "center",
          }}
        >
          <Text textStyle="paragraph/XS/semibold">AS</Text>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 0 }}>
          <Text textStyle="paragraph/S/semibold">Alex Stone</Text>
          <Text color="fg.muted" textStyle="paragraph/XS/regular">
            alex@pigeon.test
          </Text>
        </div>
      </div>
    </div>
  );
};
