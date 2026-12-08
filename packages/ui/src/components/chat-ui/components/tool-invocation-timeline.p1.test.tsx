import { expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { renderToStaticMarkup } from "react-dom/server";
import { psTheme } from "../../../theme";
import { buildChatTranscript } from "./chat-message-rows";
import { ChatToolExpansionContext } from "./chat-tool-expansion";
import type { ToolPart } from "./message-types";
import { getToolGroupLabel } from "./tool-invocation-parts";
import { ToolInvocationTimeline } from "./tool-invocation-timeline";

const invocations: ToolPart[] = [
  { type: "tool", tool: "shell", callId: "first", state: { input: { command: "ls" } } },
  { type: "tool", tool: "shell", callId: "second", state: { input: { command: "pwd" } } },
];

const markup = (expansion: Map<string, Set<string>>) =>
  renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <ChatToolExpansionContext value={expansion}>
        <ToolInvocationTimeline invocations={invocations} expansionKey="tools" />
      </ChatToolExpansionContext>
    </ChakraProvider>,
  );

const groupTrigger = (html: string) => html.match(/<button[^>]*aria-controls="[^"]+"[^>]*>/)?.[0];

test("a second tool keeps open details in view until the group is explicitly closed", () => {
  const expansion = new Map([["tools", new Set(["id:first"])]]);
  expect(groupTrigger(markup(expansion))).toContain('aria-expanded="true"');
  expansion.set("tool-group:tools", new Set());
  expect(groupTrigger(markup(expansion))).toContain('aria-expanded="false"');
});

test.each([
  { status: "pending", nativeStatus: "completed", label: "Ran 2 commands", retained: true },
  { status: "completed", nativeStatus: "output-error", label: "Ran 2 commands", retained: true },
  { status: "completed", nativeStatus: "input-streaming", label: "Running 2 commands…", retained: false },
] as const)("uses $nativeStatus consistently in the group and settled history", ({
  status,
  nativeStatus,
  label,
  retained,
}) => {
  const calls = invocations.map((tool): ToolPart => ({ ...tool, status, state: { status: nativeStatus } }));
  expect(getToolGroupLabel(calls)).toBe(label);
  const history = buildChatTranscript(
    [
      { id: "prompt", role: "user", parts: [{ type: "text", text: "Check the folder." }] },
      { id: "tools", role: "assistant", parts: calls },
    ],
    false,
  );
  expect(history.rows.some((row) => row.message.parts.some((part) => part.type === "tool"))).toBe(retained);
});

test("completed command groups show only the count before expanding", () => {
  const described: ToolPart[] = invocations.map((tool) => ({
    ...tool,
    status: "completed",
    state: { input: { command: "ls", description: "List package files" } },
  }));
  const html = renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <ToolInvocationTimeline invocations={described} />
    </ChakraProvider>,
  );
  expect(html.includes("Ran 2 commands")).toBe(true);
  expect(html.includes("List package files")).toBe(false);
});

test.each([{ earlierCalls: [] }, { earlierCalls: [invocations[0]] }])("shows the running command or thinking (%j)", ({
  earlierCalls,
}) => {
  const activeCommand: ToolPart = {
    type: "tool",
    tool: "shell",
    callId: "current",
    status: "running",
    state: { input: { command: "printf live-command", description: "Print an activity marker" } },
  };

  const render = (status: ToolPart["status"]) =>
    renderToStaticMarkup(
      <ChakraProvider value={psTheme}>
        <ToolInvocationTimeline invocations={[...earlierCalls, { ...activeCommand, status }]} activity={{}} />
      </ChakraProvider>,
    );

  const running = render("running");
  expect(running).toContain("printf live-command");
  expect(running).not.toContain("Thinking…");
  expect(running).not.toContain("Print an activity marker");
  const settled = render("completed");
  expect(settled).toContain("Thinking…");
  expect(settled).not.toContain("printf live-command");
  expect(settled).not.toContain("Print an activity marker");
});

test("the running command stays in its title when the output is open", () => {
  const running: ToolPart = {
    type: "tool",
    tool: "shell",
    callId: "current",
    status: "running",
    state: {
      input: { command: "printf live-command", description: "Print an activity marker" },
      output: "live-command",
    },
  };
  const expansion = new Map([["tools", new Set(["id:current"])]]);
  const html = renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <ChatToolExpansionContext value={expansion}>
        <ToolInvocationTimeline invocations={[running]} expansionKey="tools" activity={{}} />
      </ChatToolExpansionContext>
    </ChakraProvider>,
  );
  expect(html).toContain("printf live-command");
  expect(html).toContain('aria-label="text code block"');
  expect(html).not.toContain('aria-label="shell code block"');
});

test("keeps the file link in the disclosure while the live row shows thinking", () => {
  const read: ToolPart = {
    type: "tool",
    tool: "read",
    callId: "read",
    status: "completed",
    state: { input: { filePath: "src/example.ts" } },
  };
  const expansion = new Map([["tools", new Set(["id:read"])]]);
  const html = renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <ChatToolExpansionContext value={expansion}>
        <ToolInvocationTimeline invocations={[read]} expansionKey="tools" activity={{}} />
      </ChatToolExpansionContext>
    </ChakraProvider>,
  );
  expect(html).toContain("Thinking…");
  expect(html).toContain('aria-label="Hide tool details"');
  expect(html).toContain("example.ts");
});

test.each(["true", "Thinking…"])("keeps the outputless %s command in details while thinking", (command) => {
  const settled: ToolPart = {
    type: "tool",
    tool: "shell",
    callId: "settled",
    status: "completed",
    state: { input: { command } },
  };
  const expansion = new Map([["tools", new Set(["id:settled"])]]);
  const html = renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <ChatToolExpansionContext value={expansion}>
        <ToolInvocationTimeline invocations={[settled]} expansionKey="tools" activity={{}} />
      </ChatToolExpansionContext>
    </ChakraProvider>,
  );
  expect(html).toContain("Thinking…");
  expect(html).toContain('aria-label="Hide tool details"');
  expect(html).toContain('aria-label="shell code block"');
});

test.each([
  undefined,
  "Read the workspace",
])("shows the grouped running command once while exposing results (%s)", (description) => {
  const running: ToolPart = {
    type: "tool",
    tool: "shell",
    callId: "current",
    status: "running",
    state: { input: { command: "printf live-group", description }, output: "live-group" },
  };
  const expansion = new Map([
    ["tool-group:tools", new Set(["open"])],
    ["tools", new Set(["id:current"])],
  ]);
  const html = renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <ChatToolExpansionContext value={expansion}>
        <ToolInvocationTimeline invocations={[invocations[0], running]} expansionKey="tools" activity={{}} />
      </ChatToolExpansionContext>
    </ChakraProvider>,
  );
  expect(html).toMatch(/<button[^>]*data-scope="tooltip"[^>]*aria-expanded="true"/);
  expect(html.match(/>printf live-group</g)).toHaveLength(1);
  expect(html).toContain('aria-label="text code block"');
  expect(html).not.toContain('aria-label="shell code block"');
});
