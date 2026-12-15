import { Badge, Button, Checkbox, Dialog, HStack, Portal, Stack, Text } from "@chakra-ui/react";
import { AlertMessage, EmptyState, ScrollArea } from "@pstdio/ui";
import { useState } from "react";
import { findRule } from "./book-model";
import { BookOperation } from "./book-operation";
import type { BookClient } from "./client";
import type { BookData } from "./read";
import type { useAuthoring } from "./use-authoring";

type Amendment = BookData["amendments" | "discards"][number];
interface Props {
  data: BookData;
  state: ReturnType<typeof useAuthoring>;
  client: BookClient;
}
function Comparison({ item, data, state }: Omit<Props, "client"> & { item: Amendment }) {
  return (
    <Dialog.Root size="xl" scrollBehavior="inside">
      <Dialog.Trigger asChild>
        <Button size="xs" variant="ghost">
          Compare
        </Button>
      </Dialog.Trigger>
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>{item.title}</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>
              <Stack gap="md">
                <Text>{item.reason}</Text>
                {item.issues.length > 0 && (
                  <AlertMessage status="warning" title="Reconciliation required">
                    {item.issues.join(" ")}
                  </AlertMessage>
                )}
                {item.operations.map((operation) => (
                  <BookOperation
                    key={operation.after?.ref ?? operation.before!.ref}
                    operation={operation}
                    current={findRule(data.rules, operation.before?.ref ?? "")}
                    onOpen={state.open}
                  />
                ))}
              </Stack>
            </Dialog.Body>
            <Dialog.Footer>
              <Dialog.CloseTrigger asChild>
                <Button size="sm" variant="outline">
                  Close
                </Button>
              </Dialog.CloseTrigger>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
export function PendingChanges({ data, state, client }: Props) {
  const [selected, set] = useState(new Map<string, string>());
  const pending = [...data.amendments, ...data.discards]
    .filter((item) => !item.appliedRevision)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const checked = (item: Amendment) => selected.get(item.id) === item.digest;
  const changes = pending.filter(checked).map(({ id, digest }) => ({ id, digest }));
  const all = changes.length === pending.length;
  const request = () =>
    state.run(async () => {
      await client.commands["amendments.request"]({ workspaceId: data.workspaceId, changes });
      set(new Map());
    });
  if (!pending.length) return <EmptyState size="sm" title="No pending changes" />;
  return (
    <>
      <HStack px="md" py="xs" gap="sm" borderBottomWidth="1px" borderColor="border.subtle" flexWrap="wrap">
        <Checkbox.Root
          size="sm"
          checked={all || (changes.length ? "indeterminate" : false)}
          disabled={state.busy}
          onCheckedChange={() => set(all ? new Map() : new Map(pending.map((item) => [item.id, item.digest])))}
        >
          <Checkbox.HiddenInput />
          <Checkbox.Control />
          <Checkbox.Label>Select all</Checkbox.Label>
        </Checkbox.Root>
        <Text textStyle="label/S/regular" color="fg.muted">
          {changes.length} selected
        </Text>
        <Button ml="auto" size="xs" disabled={state.busy || !changes.length} onClick={request}>
          Request change
        </Button>
      </HStack>
      <ScrollArea flex="1" minH="0" contentProps={{ w: "full", minW: "0" }}>
        {pending.map((item) => (
          <HStack
            px="md"
            py="sm"
            borderBottomWidth="1px"
            borderColor="border.subtle"
            key={item.id}
            gap="sm"
            flexWrap="wrap"
          >
            <Checkbox.Root
              size="sm"
              minW="0"
              flex="1"
              checked={checked(item)}
              disabled={state.busy}
              onCheckedChange={() => {
                const next = new Map(selected);
                if (checked(item)) next.delete(item.id);
                else next.set(item.id, item.digest);
                set(next);
              }}
            >
              <Checkbox.HiddenInput />
              <Checkbox.Control />
              <Checkbox.Label overflowWrap="anywhere">{item.title}</Checkbox.Label>
            </Checkbox.Root>
            {item.issues.length > 0 && <Badge colorPalette="orange">Reconciliation required</Badge>}
            {"local" in item && <Badge>Workspace</Badge>}
            {item.operations.map((op) => (
              <Badge key={op.after?.ref ?? op.before?.ref}>
                {op.type} {op.after?.ref ?? op.before?.ref}
              </Badge>
            ))}
            {"local" in item && (
              <Button
                size="xs"
                variant="ghost"
                disabled={state.busy}
                onClick={() =>
                  state.run(() =>
                    client.commands["decisions.withdraw"]({
                      workspaceId: data.workspaceId,
                      id: item.local.id,
                      version: item.local.version,
                      digest: item.digest,
                    }),
                  )
                }
              >
                Undo
              </Button>
            )}
            <Comparison item={item} data={data} state={state} />
          </HStack>
        ))}
      </ScrollArea>
    </>
  );
}
