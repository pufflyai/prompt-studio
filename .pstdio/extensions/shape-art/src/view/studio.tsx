import { Box, Button, Flex, Spinner, Text } from "@chakra-ui/react";
import { createWebviewClient, type GuestHost } from "@pstdio/sdk/extensions";
import { AlertMessage, Header } from "@pstdio/ui";
import { useEffect, useState } from "react";
import type { commands } from "../commands";
import { studioChanged } from "../events";
import type { studioCommands } from "../studio-commands";
import type { StudioDraft } from "../studio-state";
import { ArtCanvas } from "./art-canvas";
import { Explore, newSeed } from "./explore";
import { Pair } from "./pair";
import { title } from "./recipe-controls";

export const Studio = (props: { host: GuestHost }) => {
  const { host } = props;
  const client = createWebviewClient<typeof studioCommands & typeof commands>(host);
  const [draft, setDraft] = useState<StudioDraft>();
  const [mode, setMode] = useState<"art" | "explore" | "pair">("art");
  const [notice, setNotice] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => {
    const client = createWebviewClient<typeof studioCommands>(host);
    let active = true;
    let generation = 0;
    const refresh = async () => {
      const request = ++generation;
      try {
        const next = await client.commands["studio.read"]();
        if (active && request === generation) {
          setDraft(next);
          setError(undefined);
        }
      } catch (cause) {
        if (active && request === generation) setError(String(cause));
      }
    };
    const unsubscribe = client.events.subscribe(studioChanged, () => void refresh());
    void refresh();
    return () => {
      active = false;
      unsubscribe();
    };
  }, [host]);
  const run = async (operation: () => Promise<unknown>) => {
    setBusy(true);
    setNotice(undefined);
    setError(undefined);
    try {
      await operation();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };
  const close = () => {
    setMode("art");
    setError(undefined);
  };
  const change = (controlId: string, value: string) =>
    void run(async () => {
      await client.commands["studio.set"]({ controlId, value });
      close();
    });
  const edit = mode === "art";
  return (
    <Flex direction="column" h="full" minH="0" minW="0" bg="bg.subtle" color="fg">
      <Header flexShrink="0" px="sm" gap="xs" flexWrap="wrap" h="auto" py="xs">
        <Text textStyle="label/M/medium" flex="1" minW="6rem" truncate>
          {draft?.id}
        </Text>
        {edit ? (
          <Flex wrap="wrap" gap="xs" align="center">
            <Button size="xs" variant="outline" disabled={busy || !draft} onClick={() => setMode("explore")}>
              Explore
            </Button>
            <Button size="xs" variant="ghost" disabled={busy || !draft} onClick={() => change("seed", newSeed())}>
              New seed
            </Button>
            <Button size="xs" variant="ghost" disabled={busy || !draft} onClick={() => setMode("pair")}>
              Export pair
            </Button>
            {draft && draft.selected !== "new" ? (
              <Button
                size="xs"
                variant="ghost"
                disabled={busy}
                onClick={() => void run(() => client.commands["studio.delete"]())}
              >
                Delete
              </Button>
            ) : null}
            <Button
              size="xs"
              variant="solid"
              disabled={busy || !draft}
              onClick={() =>
                void run(async () => {
                  const saved = await client.commands["studio.save"]();
                  setNotice(`Saved ${saved.imagePath}`);
                })
              }
            >
              Save
            </Button>
          </Flex>
        ) : (
          <Text textStyle="label/S/medium">{mode === "explore" ? "Explore" : "Export pair"}</Text>
        )}
      </Header>
      {error ? (
        <AlertMessage status="error" dismissible={Boolean(draft)}>
          {error}
        </AlertMessage>
      ) : null}
      {!draft && !error && <Spinner size="sm" />}
      {draft && edit && (
        <>
          <Box flex="1" minH="0" p="lg">
            <ArtCanvas recipe={draft.recipe} label={draft.id} />
          </Box>
          <Flex
            wrap="wrap"
            align="center"
            justify="space-between"
            gap="xs"
            px="md"
            py="sm"
            bg="bg"
            borderTopWidth="1px"
          >
            <Text textStyle="label/S/regular" color="fg.muted">
              {draft.recipe.width} × {draft.recipe.height} · {title(draft.recipe.layout)} ·{" "}
              {title(draft.recipe.palette)}
            </Text>
            <Text role="status" textStyle="label/S/regular" overflowWrap="anywhere">
              {busy ? "Working…" : notice}
            </Text>
          </Flex>
        </>
      )}
      {draft && mode === "explore" && <Explore recipe={draft.recipe} busy={busy} onChoose={change} onClose={close} />}
      {draft && mode === "pair" && (
        <Pair
          key={draft.id}
          draft={draft}
          busy={busy}
          onClose={close}
          onExport={(id) =>
            void run(async () => {
              await client.commands["piece.pair"]({ id, recipe: draft.recipe });
              setNotice(`Saved ${id} and ${id}-light in design/art`);
              close();
            })
          }
        />
      )}
    </Flex>
  );
};
