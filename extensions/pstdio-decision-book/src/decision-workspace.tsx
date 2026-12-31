import { workbenchCommands } from "@pstdio/sdk/extensions";
import type { BookClient } from "./client";
import { DecisionBoard } from "./decision-board";
import type { DecisionActions } from "./decision-card";
import { decisionId, decisionKind, decisionLabel } from "./decision-list";
import type { Decision, DecisionView } from "./decisions";
import type { BookData } from "./read";
import { bookTarget, openTarget, resourceTarget } from "./targets";
import type { useAuthoring } from "./use-authoring";
import { SavedBookView } from "./view-preferences";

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

  const chapter = state.source?.type === "chapter" ? state.chapter : undefined;
  // Show the saved result immediately, even while the updated book is still loading.
  const save = async (command: () => Promise<Decision>) => {
    const saved = await state.request(command);
    state.cacheDecision(saved);
    return saved;
  };
  const openTab = (id: string) =>
    client.navigation.open({
      kind: "compound",
      targets: [bookTarget, { kind: "panel", panel: { kind: "page-slot", page: bookTarget.page, id } }],
    });
  const chat = (item: Decision, instruction: string) =>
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
              `Workspace ${workspaceId} · ID ${decisionId(item)}`,
              "Use pst pstdio.decision-book read to check the latest entry. Show proposed rule changes here and apply them only after I approve.",
            ].join("\n"),
          },
        },
      });
      await state.closeDialog();
    });
  const navigate = (row: Decision, replace?: boolean) =>
    state.run(async () => {
      const kind = decisionKind(row);
      const label = decisionLabel(row);
      if (!state.source || (!replace && state.source.id !== row.id)) {
        await client.navigation.open(openTarget(kind, row.id, label, projectId, !!record));
        return state.closeDialog();
      }
      if (kind !== state.source.type || row.id !== state.source.id) {
        const { resource, page } = resourceTarget(kind, row.id, label, projectId);
        await client.navigation.open({ kind: "viewer", operation: "replace", from: state.source, resource, page });
      }
    });
  const change: DecisionActions["change"] = async (item, change) => {
    const { canonical } = item;
    if (canonical && change.type === "approve") {
      await state.request(() =>
        client.commands["decisions.accept"]({ workspaceId, id: item.id, bookDigest: data.bookDigest }),
      );
      return { ...item, stage: "accepted", canonical: { ...canonical, status: "accepted" } };
    }
    if (change.type !== "discard" && change.type !== "discard-alternative")
      return save(() => client.commands["decisions.change"]({ ...identify(item), change }));
    await state.request(async () => {
      await client.commands["decisions.discard"]({
        ...identify(item),
        bookDigest: data.bookDigest,
        alternative: change.type === "discard-alternative",
      });
      // A removed entry has no page to return to.
      if (record && change.type === "discard") {
        await openTab(decisionKind(item) === "idea" ? "ideas" : "decisions");
        await state.closeDialog();
      }
    });
  };
  const inspect = async (item: Decision) => {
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
  };
  const actions: DecisionActions = {
    snapshotKey: data.bookDigest,
    amendments: data.amendments,
    reviews: data.reviews,
    rules: data.rules,
    busy: state.busy,
    onRule: state.open,
    chat,
    change,
    inspect,
    answer: async (review, item, answer) => {
      const { id, at } = review;
      const params = { workspaceId, id, at, version: item.history.length, answer, bookDigest: data.bookDigest };
      const result = await state.request(() => client.commands["review.answer"](params));
      if (result.told === false) {
        state.setWarning("Your answer is saved, but the session that asked could not be told.");
      }

      if (answer.choice === "accept") {
        navigate({ ...item, stage: "accepted" }, true);
      } else if (answer.choice === "discard") {
        state.run(async () => {
          await openTab("ideas");
          await state.closeDialog();
        });
      }
    },
  };
  const board = (
    <DecisionBoard
      {...actions}
      key={JSON.stringify([workspaceId, view, record?.id])}
      workspaceId={workspaceId}
      chapter={chapter}
      revisit={revisit}
      reports={data.reports}
      view={view}
      record={record}
      navigate={navigate}
      items={data.decisions}
      capture={(idea, proposal, audit, description) =>
        save(() => client.commands["decisions.capture"]({ workspaceId, idea, proposal, audit, description }))
      }
    />
  );
  if (record || revisit) {
    return board;
  }

  return (
    <SavedBookView
      key={JSON.stringify([workspaceId, view, chapter])}
      preferences={client.preferences}
      workspaceId={workspaceId}
      view={view}
      chapter={chapter}
    >
      {board}
    </SavedBookView>
  );
}
