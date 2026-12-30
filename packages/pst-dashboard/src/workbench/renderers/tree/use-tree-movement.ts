import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { TreeNode, TreeViewSection, WorkbenchCore } from "../../model";
import { classifyApiWrite } from "../../model/registries/mutations/operation-failures";
import type { OperationRead } from "../../model/registries/mutations/operation-types";
import {
  getWorkbenchOperations,
  operationSubject,
  resourceOperationSubject,
} from "../../model/registries/mutations/operations";
import { reportUserActionError } from "../../model/shared/run-user-action";
import { getWorkbenchQueries } from "../../model/workbench-queries";
import { findNodeInSections } from "./tree-list-adapter";
import { appendTreeMoveBatch, type TreeMoveBatch, treeMoveBatchPreview } from "./tree-move-batch";
import { previewTreeMove, type TreeMoveIntent } from "./tree-move-preview";

const domain = "tree.move";
interface SharedTreeMove {
  scope: string;
  move: TreeMoveIntent;
}

type MovementInput = {
  workbench: WorkbenchCore;
  projectId?: string;
  scope: string;
  body: TreeViewSection[];
  revision?: symbol;
  childrenByNodeId: Record<string, TreeNode[]>;
  persist?: (sourceId: string, targetId?: string, position?: TreeMoveIntent["position"]) => Promise<boolean>;
  canMove(sourceId: string, targetId?: string): boolean;
  read: Pick<OperationRead, "key" | "refresh">;
  onError?: (error: unknown) => void;
};

const treeMoveSubject = (input: MovementInput, node?: TreeNode | null) =>
  node?.resource
    ? resourceOperationSubject({ ...node.resource, projectId: node.resource.projectId ?? input.projectId })
    : operationSubject("tree-node", input.projectId, input.scope, node?.id);

export const useTreeMovement = (input: MovementInput) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, projectId, scope, body, revision, childrenByNodeId, persist, canMove, read, onError } = input;
  const operations = getWorkbenchOperations(getWorkbenchQueries(workbench));
  const { pending: shared } = useSyncExternalStore(
    operations.subscribe,
    operations.getSnapshot,
    operations.getSnapshot,
  );
  const [batch, setBatch] = useState<TreeMoveBatch>({ scope, snapshot: { body, childrenByNodeId }, moves: [] });
  const latestRevision = useRef(revision);
  const latestBody = useRef(body);
  useLayoutEffect(() => {
    latestRevision.current = revision;
    latestBody.current = body;
  }, [revision, body]);
  const current = { scope, body, childrenByNodeId, revision };
  // Keep the originating snapshot until its first canonical read, including lazy children whose IDs can change.
  const local = treeMoveBatchPreview({ ...batch, moves: batch.moves.filter(({ saved }) => saved) }, current);
  const pending = shared.flatMap((entry) => {
    if (entry.domain !== domain || entry.projectId !== projectId || entry.status === "unknown" || !entry.intent)
      return [];
    const operation = entry.intent as SharedTreeMove;
    return operation.scope === scope ? [operation.move] : [];
  });
  const projected = pending.reduce(
    (sections, move) => previewTreeMove(sections, local.childrenByNodeId, move),
    local.body,
  );
  useEffect(() => {
    if (!batch.moves.length || local.active || pending.length) return;
    setBatch({ scope, snapshot: { body, childrenByNodeId }, moves: [] });
  }, [scope, body, childrenByNodeId, batch.moves.length, local.active, pending.length]);

  /** Resolves to whether the move was saved. Failures are reported here. */
  const moveNode = async (
    sourceId: string,
    targetId?: string,
    position: TreeMoveIntent["position"] = "inside",
  ): Promise<boolean> => {
    if (!persist || !canMove(sourceId, targetId)) return false;
    const source = findNodeInSections(body, sourceId, childrenByNodeId);
    const target = targetId ? findNodeInSections(body, targetId, childrenByNodeId) : undefined;
    const subjects = [treeMoveSubject(input, source), treeMoveSubject(input, target)];
    const blocked = operations
      .getSnapshot()
      .pending.some(
        (entry) =>
          (entry.status === "unknown" || entry.status === "unconfirmed") &&
          entry.subjects.some((subject) => subjects.includes(subject)),
      );
    const report = onError ?? ((error: unknown) => reportUserActionError(workbench, "Move", error));
    if (blocked) {
      report(new Error("This tree has an unfinished move. Check System activity."));
      return false;
    }
    const move = targetId ? { sourceId, targetId, position } : undefined;
    // The read and body current when the write starts are the last ones known to lack it. The operation resolves
    // only after refreshing the tree, and a background refresh can replace the body without a new read, so a later
    // body by then includes the move.
    let written: { after: symbol | undefined; body: TreeViewSection[] } | undefined;
    try {
      const attempt = operations.submit({
        domain,
        projectId,
        subjects,
        title: source?.label ? translate("moveNamed", { name: source.label }) : translate("moveItem"),
        source: source?.resource,
        draft: { sourceId, targetId, position },
        intent: move ? ({ scope, move } satisfies SharedTreeMove) : undefined,
        classify: classifyApiWrite,
        async write(signal) {
          signal.throwIfAborted();
          written = { after: latestRevision.current, body: latestBody.current };
          if (!(await persist(sourceId, targetId, position))) throw new Error("The tree move was rejected.");
        },
        originatingRead: read,
      });
      if (move) setBatch((previous) => appendTreeMoveBatch(previous, current, { token: attempt.id, intent: move }));
      return await attempt.result.then(
        () => {
          setBatch((previous) => ({
            ...previous,
            moves: previous.moves.map((item) =>
              item.token === attempt.id ? { ...item, saved: written ?? { after: latestRevision.current } } : item,
            ),
          }));
          return true;
        },
        (error: unknown) => {
          setBatch((previous) => ({ ...previous, moves: previous.moves.filter(({ token }) => token !== attempt.id) }));
          report(error);
          return false;
        },
      );
    } catch (error) {
      report(error);
      return false;
    }
  };
  return {
    body: projected,
    childrenByNodeId: projected === local.body ? local.childrenByNodeId : {},
    moveNode: persist ? moveNode : undefined,
  };
};
