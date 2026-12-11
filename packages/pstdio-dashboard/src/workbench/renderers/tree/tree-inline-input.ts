import type { TreeListNode, TreeListSection } from "@pstdio/ui";
import { createElement, useState } from "react";
import {
  buildCommandParamInitialValues,
  resolveCommandResourceParams,
} from "../../shell/command-palette/command-palette-params";
import { WorkbenchIcon } from "../../shell/shared/icon";
import type { TreeActionParamsRequest } from "./tree-actions";

const actionInputOwner = Symbol("tree action input owner");
const pendingInputIds = new WeakMap<TreeActionParamsRequest, number>();
let nextPendingInputId = 0;

const pendingInputBaseId = (request: TreeActionParamsRequest) => {
  let id = pendingInputIds.get(request);
  if (id === undefined) {
    id = nextPendingInputId++;
    pendingInputIds.set(request, id);
  }
  return `workbench:inline-input:${id}`;
};

/** The native tree owns pending edits; extensions receive only the completed command. */
export const withTreeInlineInput = (
  sections: TreeListSection[],
  request: TreeActionParamsRequest | null,
  close: () => void,
) => {
  const presentation = request?.inlineInput;
  if (!presentation || !request) return sections;
  const { field } = presentation;
  const { record, context, args } = request.request;
  const { resourceMutation } = record.command;
  const descriptor = record.command.params?.[field];
  if (!descriptor || descriptor.type !== "text") return sections;
  const initial = buildCommandParamInitialValues({ [field]: descriptor }, args, context, resourceMutation)[field];
  const input = {
    [actionInputOwner]: request,
    ariaLabel: descriptor.label ?? request.request.label,
    defaultValue: typeof initial === "string" ? initial : undefined,
    onCommit: async (value: string) => {
      const name = value.trim();
      if (descriptor.required && !name) throw new Error(`${descriptor.label ?? field} is required`);
      const params = {
        ...(args && typeof args === "object" ? args : {}),
        ...resolveCommandResourceParams(record.command.params, args, context),
        [field]: name,
      };
      const optimisticRename = resourceMutation?.kind === "rename";
      await request.run(params, optimisticRename ? close : undefined);
      close();
    },
    onCancel: close,
  };
  const existingIds = new Set<string>();
  const collectIds = (nodes: TreeListNode[]) => {
    for (const node of nodes) {
      existingIds.add(node.id);
      collectIds(node.children ?? []);
    }
  };
  for (const section of sections) collectIds(section.nodes);
  const pendingBaseId = pendingInputBaseId(request);
  let pendingId = pendingBaseId;
  for (let suffix = 1; existingIds.has(pendingId); suffix++) pendingId = `${pendingBaseId}:${suffix}`;
  const pending: TreeListNode = {
    id: pendingId,
    label: "",
    icon: request.icon ? createElement(WorkbenchIcon, { name: request.icon }) : undefined,
    rowVariant: "file",
    canReorder: false,
    inlineInput: { ...input, cancelFocusId: presentation.nodeId },
  };
  const nodes = (values: TreeListNode[]): TreeListNode[] =>
    values.map((node) => {
      if (node.id === presentation.nodeId) {
        if (presentation.placement === "replace") return { ...node, inlineInput: input };
        return { ...node, isContainer: true, children: [pending, ...(node.children ?? [])] };
      }
      return node.children ? { ...node, children: nodes(node.children) } : node;
    });
  return sections.map((section, index) => {
    if (request.sectionId && request.sectionId !== section.id) return section;
    return {
      ...section,
      nodes:
        !presentation.nodeId && (request.sectionId || index === 0) ? [pending, ...section.nodes] : nodes(section.nodes),
    };
  });
};

interface TreeInputExpansion {
  expandedNodeIds: string[];
  expandedSectionIds: string[];
}

export const treeActionParamsFallback = (
  sections: TreeListSection[],
  request: TreeActionParamsRequest | null,
  expansion: TreeInputExpansion = { expandedNodeIds: [], expandedSectionIds: [] },
) => {
  if (!request?.inlineInput) return request;
  const hasInput = (nodes: TreeListNode[]): boolean =>
    nodes.some(
      (node) =>
        (node.inlineInput && actionInputOwner in node.inlineInput && node.inlineInput[actionInputOwner] === request) ||
        (expansion.expandedNodeIds.includes(node.id) && hasInput(node.children ?? [])),
    );
  const inlineVisible = sections.some(
    (section) =>
      (section.collapsible === false ||
        section.label === undefined ||
        expansion.expandedSectionIds.includes(section.id)) &&
      hasInput(section.nodes),
  );
  return inlineVisible ? null : request;
};

export const useTreeActionInput = (scope: string) => {
  const [current, setCurrent] = useState<{ scope: string; request: TreeActionParamsRequest | null }>({
    scope,
    request: null,
  });
  if (current.scope !== scope) setCurrent({ scope, request: null });
  const request = current.scope === scope ? current.request : null;
  const close = () => setCurrent((value) => (value.request === request ? { scope, request: null } : value));
  return {
    request,
    setRequest: (request: TreeActionParamsRequest | null) => setCurrent({ scope, request }),
    close,
    sections: (sections: TreeListSection[]) => withTreeInlineInput(sections, request, close),
  };
};
