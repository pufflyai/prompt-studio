import { describe, expect, test } from "bun:test";
import {
  buildCommandParamInitialValues,
  createCommandFilesParamValue,
  hasCommandParameters,
  listCommandParamEntries,
  mergeCommandParamArgs,
  mergePreparedValues,
  normalizeCommandParamValues,
  resolveCommandResourceParams,
  visibleCommandParams,
} from "./command-palette-params";

describe("command palette params", () => {
  test("prefills an owned rename label from the explicit resource without overriding input", () => {
    const schema = { name: { type: "text", required: true } };
    const mutation = { kind: "rename" as const, resourceType: "artifact", idParam: "artifactId", labelParam: "name" };
    const context = { resource: { type: "artifact", id: "b", label: "Current B" } };
    expect(buildCommandParamInitialValues(schema, undefined, context, mutation)).toEqual({ name: "Current B" });
    expect(buildCommandParamInitialValues(schema, { name: "" }, context, mutation)).toEqual({ name: "" });
    expect(buildCommandParamInitialValues(schema, { artifactId: "a" }, context, mutation)).toEqual({ name: "" });
  });
  test("detects commands with declared params", () => {
    expect(hasCommandParameters(undefined)).toBe(false);
    expect(hasCommandParameters({})).toBe(false);
    expect(hasCommandParameters({ title: { type: "text" } })).toBe(true);
  });
  test("builds editable initial values from defaults and contributed args", () => {
    expect(
      buildCommandParamInitialValues(
        {
          title: { type: "text", defaultValue: "Untitled" },
          amount: { type: "number", defaultValue: 1 },
          tags: { type: "json", defaultValue: [] },
        },
        { amount: 2 },
      ),
    ).toEqual({ title: "Untitled", amount: "2", tags: "[]" });
  });
  test("keeps existing file refs separate from pending browser files", () => {
    expect(
      buildCommandParamInitialValues(
        {
          files: { type: "files", defaultValue: ["default-ref"] },
        },
        { files: ["preset-ref"] },
      ),
    ).toEqual({ files: { refs: ["preset-ref"], uploads: [] } });
  });
  test("keeps one existing ref for a single-file parameter", () => {
    expect(
      buildCommandParamInitialValues({ files: { type: "files", multiple: false } }, { files: ["first", "second"] }),
    ).toEqual({ files: { refs: ["first"], uploads: [] } });
  });
  test("deduplicates selection options by value", () => {
    const entries = listCommandParamEntries({
      labels: {
        type: "multi-select",
        options: [
          { value: "bug", label: "Bug" },
          { value: "bug", label: "Bug duplicate" },
          { value: "feature", label: "Feature" },
        ],
      },
    });
    expect(entries[0]?.options).toEqual([
      { value: "bug", label: "Bug" },
      { value: "feature", label: "Feature" },
    ]);
  });
  test("omits parameters resolved from the active resource", () => {
    expect(
      listCommandParamEntries({
        ticketId: { type: "text", required: true, resolvedFrom: "resource" },
        context: { type: "longtext" },
      }).map((entry) => entry.key),
    ).toEqual(["context"]);
  });
  test("builds editable resource param initial values from command context", () => {
    expect(
      buildCommandParamInitialValues(
        {
          workspaceId: { type: "text", required: true },
          workspace: { type: "resource", resourceType: "workspace", required: true },
          status: { type: "text", defaultValue: "review-ready" },
        },
        undefined,
        {
          resource: {
            type: "workspace",
            id: "workspace-1",
            label: "T-1_A1",
          },
        },
      ),
    ).toEqual({
      workspaceId: "workspace-1",
      workspace: '{"type":"workspace","id":"workspace-1","label":"T-1_A1"}',
      status: "review-ready",
    });
  });
  test("normalizes form values into command params", () => {
    expect(
      normalizeCommandParamValues(
        {
          title: { type: "text" },
          count: { type: "number" },
          enabled: { type: "boolean" },
          tags: { type: "json" },
          workspace: { type: "workspace" },
          empty: { type: "text" },
        },
        {
          title: "New ticket",
          count: "3",
          enabled: true,
          tags: '["bug"]',
          workspace: '{"providerId":"pstdio.worktree","params":{"base":"main"}}',
          empty: "",
        },
      ),
    ).toEqual({
      title: "New ticket",
      count: 3,
      enabled: true,
      tags: ["bug"],
      workspace: { providerId: "pstdio.worktree", params: { base: "main" } },
    });
  });
  test("preserves pending file values for host preparation", () => {
    const file = new File(["first"], "first.csv", { type: "text/csv" });
    const files = createCommandFilesParamValue({
      refs: ["existing-ref"],
      uploads: [{ id: "first", file, status: "queued" }],
    });
    expect(normalizeCommandParamValues({ files: { type: "files", required: true } }, { files })).toEqual({ files });
  });
  test("requires either an existing ref or a pending file", () => {
    expect(() =>
      normalizeCommandParamValues(
        { files: { type: "files", label: "Data files", required: true } },
        { files: createCommandFilesParamValue() },
      ),
    ).toThrow("Missing required parameter: Data files");
  });
});

test("preserves raw hidden action args and resolves missing values from resource metadata and identity", () => {
  const schema = {
    instance: { type: "text", resolvedFrom: "resource" as const },
    ids: { type: "list", resolvedFrom: "resource" as const },
    instanceId: { type: "text", resolvedFrom: "resource" as const },
    title: { type: "text" },
  };
  const args = { instance: "explicit", ids: ["one", "two"], title: "Original" };
  const resolved = resolveCommandResourceParams(schema, args, {
    resource: { type: "instance", id: "first", metadata: { instance: "metadata" } },
  });
  expect(resolved).toEqual({ instance: "explicit", ids: ["one", "two"], instanceId: "first" });
  expect(mergeCommandParamArgs(args, { ...resolved, title: "Edited" }, schema)).toEqual({
    instance: "explicit",
    ids: ["one", "two"],
    instanceId: "first",
    title: "Edited",
  });
  expect(
    resolveCommandResourceParams(schema, undefined, {
      resource: { type: "instance", id: "second", metadata: { instance: "metadata" } },
    }).instance,
  ).toBe("metadata");
});

test("cleared optional input values replace static action defaults", () => {
  const schema = { locale: { type: "select" }, tags: { type: "multi-select" } };
  const normalized = normalizeCommandParamValues(schema, { locale: "", tags: [] });
  expect(mergeCommandParamArgs({ source: "toolbar", locale: "de", tags: ["old"] }, normalized, schema)).toEqual({
    source: "toolbar",
  });
});

test("a conditional harness field is omitted when switching away from a new session", () => {
  const schema = {
    target: { type: "select" },
    configuration: { type: "harness", metadata: { visibleWhen: { key: "target", equals: "new" } } },
  };
  expect(visibleCommandParams(schema, { target: "new" })).toEqual(schema);
  const remote = {
    ...schema.configuration,
    type: "select",
    options: { commandId: "options", valueField: "id", labelField: "name" },
  };
  expect(visibleCommandParams({ remote }, { target: "existing" })).toEqual({ remote });
  expect(visibleCommandParams(schema, { target: "existing" })).toEqual({ target: schema.target });
});

test("visibility follows the typed controller and keeps numeric zero distinct from empty", () => {
  const count = { type: "number", defaultValue: 2 };
  const helper = { type: "text", metadata: { visibleWhen: { key: "count", equals: 2 } } };
  const schema = { count, helper };
  expect(visibleCommandParams(schema, buildCommandParamInitialValues(schema, {}))).toEqual(schema);
  expect(visibleCommandParams(schema, { count: "2.0" })).toEqual(schema);
  expect(visibleCommandParams({ ...schema, count: { type: "text" } }, { count: "2" })).not.toHaveProperty("helper");
  const zero = { type: "text", metadata: { visibleWhen: { key: "count", equals: 0 } } };
  expect(visibleCommandParams({ count, zero }, { count: "" })).not.toHaveProperty("zero");
  expect(visibleCommandParams({ count, zero }, { count: "0" })).toHaveProperty("zero");
});

test("resource values control visibility and preparation merges only visible fields", () => {
  const schema = {
    mode: { type: "text", resolvedFrom: "resource" as const },
    title: { type: "text", metadata: { visibleWhen: { key: "mode", equals: "new" } } },
    files: { type: "files" },
  };
  const resolved = resolveCommandResourceParams(schema, { mode: "new" }, undefined);
  const draft = buildCommandParamInitialValues(schema, { title: "draft" });
  expect(visibleCommandParams(schema, draft, resolved)).toEqual(schema);
  const hidden = visibleCommandParams(schema, draft, { mode: "old" });
  expect(hidden).not.toHaveProperty("title");
  const prepared = mergePreparedValues(draft, hidden, { files: ["file-ref"] });
  expect(prepared.title).toBe("draft");
  expect(prepared.files).toMatchObject({ refs: ["file-ref"] });
  expect(normalizeCommandParamValues(hidden, prepared)).not.toHaveProperty("title");
});
