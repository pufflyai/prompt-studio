import { RuleTools } from "./book-browser";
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
}
const identify = (item: Decision) => ({ workspaceId: item.workspaceId, id: item.id, version: item.history.length });
export function DecisionWorkspace({ data, state, client, projectId, view, record }: Props) {
  const { workspaceId } = data;
  const rule = record?.canonical && data.rules.find((r) => r.ref === record.id);
  const chapter = state.source?.type === "chapter" ? state.chapter : undefined;
  // Show the saved result immediately, even while the updated book is still loading.
  const save = async (command: () => Promise<Decision>) => {
    const saved = (await state.request(command)) as Decision;
    state.cacheDecision(saved);
    return saved;
  };
  const openConflicts = async () =>
    client.navigation.open({
      kind: "page",
      page: { kind: "page", id: "book" },
      params: { review: "Conflicts" },
    });
  return (
    <DecisionBoard
      key={JSON.stringify([workspaceId, view, record?.id])}
      view={view}
      record={record}
      navigate={(next, row, reviewAmendment) =>
        state.run(async () => {
          if (!row) return client.navigation.open({ ...bookTarget, params: { review: next } });
          const kind = decisionKind(row);
          const label = decisionLabel(row);
          if (!state.source || state.source.id !== row.id)
            return client.navigation.open(openTarget(kind, row.id, label, projectId, kind === "idea" || !!record));
          if (kind !== state.source.type) {
            const { resource, page } = resourceTarget(kind, row.id, label, projectId);
            await client.navigation.open({ kind: "viewer", operation: "replace", from: state.source, resource, page });
          }
          if (reviewAmendment) await openConflicts();
        })
      }
      tools={rule && <RuleTools rule={rule} chapters={data.chapters} state={state} />}
      items={chapter ? data.decisions.filter((d) => d.canonical?.chapter === chapter) : data.decisions}
      busy={state.busy}
      rules={data.rules}
      onRule={state.open}
      amendments={data.amendments}
      onAmendment={({ id, digest }, action) =>
        state.run(async () => {
          if (action === "discard") return client.commands["amendments.discard"]({ id });
          return client.commands[`amendments.${action}`]({ id, expectedDigest: digest });
        })
      }
      capture={(idea, proposal, audit, description) =>
        save(() => client.commands["decisions.capture"]({ workspaceId, idea, proposal, audit, description }))
      }
      change={async (item, change) => {
        if (rule && change.type === "discard-alternative")
          return state.save(
            { ...rule, alternative: undefined },
            "Discard the alternative and retain the current decision.",
            rule,
          );
        return save(() => client.commands["decisions.change"]({ ...identify(item), change }));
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
      suggest={(item) =>
        state.run(async () => {
          const p = item.proposal!;
          const rule = data.rules.find((r) => r.ref === p.ref);
          if (!rule || !p.conflict || rule.statement.split(p.conflict).length !== 2)
            throw new Error("Rule changed. Check the original clause before amending.");
          const after = { ...rule, statement: rule.statement.replace(p.conflict, () => p.choice) };
          await client.commands["amendments.create"]({
            workspaceId,
            title: p.question,
            reason: p.rationale || p.context || p.choice,
            operations: [{ type: "AMEND", before: rule, after }],
          });
          await openConflicts();
        })
      }
    />
  );
}
