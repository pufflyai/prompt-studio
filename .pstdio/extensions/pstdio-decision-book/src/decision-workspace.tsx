import { workbenchCommands } from "@pstdio/sdk/extensions";
import { useMemo } from "react";
import type { BookClient } from "./client";
import { DecisionBoard } from "./decision-board";
import { decisionKind, decisionLabel } from "./decision-list";
import type { Decision, DecisionView } from "./decisions";
import type { BookData } from "./read";
import { bookTarget, openTarget, resourceTarget } from "./targets";
import type { useAuthoring } from "./use-authoring";

interface Props {
  data: BookData;
  state: ReturnType<typeof useAuthoring>;
  client: BookClient;
  projectId: string;
  view: DecisionView;
  record?: Decision;
  revisit: boolean;
}
const identify = (item: Decision) => ({ workspaceId: item.workspaceId, id: item.id, version: item.history.length });
export function DecisionWorkspace({ data, state, client, projectId, view, record, revisit }: Props) {
  const { workspaceId } = data;
  const statusTime = useMemo(() => client.commands["status.time"], [client]);

  const chapter = state.source?.type === "chapter" ? state.chapter : undefined;
  // Show the saved result immediately, even while the updated book is still loading.
  const save = async (command: () => Promise<Decision>) => {
    const saved = (await state.request(command)) as Decision;
    state.cacheDecision(saved);
    return saved;
  };
  const openTab = (id: string, term?: string) =>
    client.navigation.open({
      kind: "compound",
      targets: [
        { ...bookTarget, params: { term: term ?? "" } },
        { kind: "panel", panel: { kind: "page-slot", page: bookTarget.page, id } },
      ],
    });
  return (
    <DecisionBoard
      chapter={chapter}
      snapshotKey={`${data.head}:${data.bookDigest}`}
      statusTime={statusTime}
      revisit={revisit}
      glossary={(term) =>
        state.run(async () => {
          await openTab("glossary", term);
          await state.closeDialog();
        })
      }
      reports={data.reports}
      chat={(item, instruction) =>
        state.run(async () => {
          await client.navigation.open({
            kind: "command",
            target: {
              command: workbenchCommands.openSessionDraft,
              params: {
                label: "Decision Book",
                text: [
                  instruction,
                  `Decision Book · ${decisionLabel(item)}`,
                  `Workspace ${workspaceId} · ID ${item.id}`,
                  "Use pst pstdio.decision-book read to check the latest entry. Stage proposed rule changes for review.",
                ].join("\n"),
              },
            },
          });
          await state.closeDialog();
        })
      }
      key={JSON.stringify([workspaceId, view, record?.id])}
      view={view}
      record={record}
      navigate={(row, reviewAmendment, replace) =>
        state.run(async () => {
          const kind = decisionKind(row);
          const label = decisionLabel(row);
          if (!state.source || (!replace && state.source.id !== row.id)) {
            await client.navigation.open(openTarget(kind, row.id, label, projectId, kind === "idea" || !!record));
            return state.closeDialog();
          }
          if (kind !== state.source.type || row.id !== state.source.id) {
            const { resource, page } = resourceTarget(kind, row.id, label, projectId);
            await client.navigation.open({ kind: "viewer", operation: "replace", from: state.source, resource, page });
          }
          if (reviewAmendment) await openTab("pending");
        })
      }
      items={data.decisions}
      busy={state.busy}
      rules={data.rules}
      onRule={state.open}
      amendments={data.amendments}
      capture={(idea, proposal, audit, description) =>
        save(() => client.commands["decisions.capture"]({ workspaceId, idea, proposal, audit, description }))
      }
      change={async (item, change) => {
        if (change.type !== "discard" && change.type !== "discard-alternative")
          return save(() => client.commands["decisions.change"]({ ...identify(item), change }));
        await state.request(async () => {
          await client.commands["decisions.stage-discard"]({
            ...identify(item),
            bookDigest: data.bookDigest,
            alternative: change.type === "discard-alternative",
          });
          await openTab("pending");
          await state.closeDialog();
        });
      }}
      inspect={async (item) => {
        const result = await client.commands["decisions.preview"](identify(item));
        await client.navigation.open({
          kind: "dialog",
          page: { kind: "page", id: "canvas", extensionId: "pstdio.canvas" },
          resource: {
            type: "canvas",
            id: result.resourceId,
            extensionId: "pstdio.canvas",
            projectId,
            label: item.proposal!.question,
          },
        });
        return result.preview;
      }}
    />
  );
}
