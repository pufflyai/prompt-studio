import { afterAll, beforeAll, expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { useState } from "react";
import { renderToString } from "react-dom/server";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { psTheme } from "@/theme";
import { createSerializedPromptState } from "../utils/editor-state";
import { ChatMessage } from "./ai-message";
import { ChatMessageRowLayout } from "./chat-message-row-layout";
import { MessagePartsRenderer } from "./message-parts-renderer";
import type { SessionMessage } from "./message-types";
import { useChatInputText } from "./use-chat-input-text";
import { useQueuedFollowUpComposer } from "./use-queued-follow-up-composer";

const actEnvironment = Object.getOwnPropertyDescriptor(globalThis, "IS_REACT_ACT_ENVIRONMENT");
beforeAll(() => {
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { configurable: true, value: true });
});
afterAll(() => {
  if (actEnvironment) Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", actEnvironment);
  else Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

test("typing and moving the caret retain the draft for queue switches without rendering the queue", async () => {
  const item = { id: "queued", prompt: "Next" };
  let draft = "";
  const listeners = new Set<() => void>();
  const draftSource = {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => draft,
  };
  const publish = (value: string) => {
    draft = value;
    for (const listener of listeners) listener();
  };
  let renders = 0;
  let queue!: ReturnType<typeof useQueuedFollowUpComposer>;
  const Composer = () => {
    renders++;
    queue = useQueuedFollowUpComposer({
      queuedFollowUps: [item],
      defaultValue: "",
      draftSource,
      canSubmitDraft: (value) => !value.startsWith("/"),
      onChange: publish,
    });
    return null;
  };
  let tree!: ReactTestRenderer;
  try {
    await act(() => {
      tree = create(<Composer />);
    });
    const mounted = renders;
    const point = { type: "text" as const, path: [0, 0], offset: 2 };
    const selection = { anchor: point, focus: point };
    const state = createSerializedPromptState("draft");
    await act(() => {
      queue.changeState("draft", state);
      queue.change("draft");
      queue.changeSelection(selection);
    });
    expect(draft).toBe("draft");
    expect(renders).toBe(mounted);
    await act(() => queue.edit(item));
    expect(queue.draftValue).toBe("draft");
    await act(() => queue.change("New"));
    expect(queue.dirtyItemIds).toEqual([item.id]);
    const editing = renders;
    await act(() => {
      queue.changeState("New edit", createSerializedPromptState("New edit"));
      queue.change("New edit");
    });
    expect(renders).toBe(editing);
    await act(() => queue.selectDraft());
    expect(queue.editorState).toBe(state);
    expect(queue.initialSelection).toEqual(selection);
    await act(() => queue.edit(item));
    expect(queue.inputValue).toBe("New edit");
    await act(() => queue.change(item.prompt));
    expect(queue.dirtyItemIds).toEqual([]);
    await act(() => queue.selectDraft());
    await act(() => publish("/command"));
    expect(queue.inputValue).toBe("/command");
    expect(queue.canSubmit).toBe(false);
    await act(() => publish(""));
    expect(queue.inputValue).toBe("");
    expect(queue.canSubmit).toBe(true);
  } finally {
    await act(() => tree?.unmount());
  }
});

test("stream updates leave completed message content mounted without rendering it again", async () => {
  const reply = (id: string, message: string): SessionMessage => ({
    id,
    role: "assistant",
    parts: [
      { type: "text", text: message },
      { type: "reasoning", text: "Thinking" },
    ],
  });
  const earlier = reply("earlier", "Previous");
  const measureElement = () => {};
  const view = (tail: string, first = { ...earlier, parts: [...earlier.parts] }) => (
    <ChakraProvider value={psTheme}>
      {[first, reply("active", tail)].map((message, index) => (
        <ChatMessageRowLayout
          key={message.id}
          rowType="response"
          rowId={message.id}
          continues={false}
          message={message}
          index={index}
          start={index * 100}
          hasGap={false}
          occurrences={1}
          measureElement={measureElement}
          onForkMessage={() => {}}
          streaming={index === 1}
          hideQuestionForms
          showAssistantActions={false}
        />
      ))}
    </ChakraProvider>
  );
  let tree!: ReactTestRenderer;
  // The read-only editor listens for window messages and the scroll area looks up its DOM node.
  const documentProperty = Object.getOwnPropertyDescriptor(globalThis, "document");
  if (!documentProperty)
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: { getElementById: () => null },
    });
  const windowProperty = Object.getOwnPropertyDescriptor(globalThis, "window");
  if (!windowProperty)
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: Object.assign(new EventTarget(), { location: new URL("https://chat.test") }),
    });
  const content = () => tree.root.findAllByType(MessagePartsRenderer).map((part) => part.props);
  try {
    await act(() => {
      tree = create(view("First"));
    });
    // The transcript owns vertical scrolling, including while its tail is growing.
    expect(tree.root.findAllByProps({ "data-scope": "scroll-area", "data-part": "viewport" })).toHaveLength(0);
    const [before] = content();
    await act(() => tree.update(view("Second")));
    expect(content()[1].message.parts[0].text).toBe("Second");
    expect(content()[0]).toBe(before);
    await act(() => tree.update(view("Second", reply("earlier", "Changed"))));
    expect(content()[0].message.parts[0].text).toBe("Changed");
  } finally {
    await act(() => tree?.unmount());
    if (!documentProperty) Reflect.deleteProperty(globalThis, "document");
    if (!windowProperty) Reflect.deleteProperty(globalThis, "window");
  }
});

test("a delayed submission failure puts the sent draft back into the mounted editor", async () => {
  const message = "First\n\nSecond";
  const original = createSerializedPromptState(message);
  const empty = createSerializedPromptState("");
  // Like Lexical, the editor takes its initial state only when it mounts.
  const Editor = ({ initial }: { initial: string }) => {
    const [value] = useState(initial);
    return <input value={value} readOnly />;
  };
  let input!: ReturnType<typeof useChatInputText>;
  const Composer = ({ value }: { value: string }) => {
    input = useChatInputText(value);
    return <Editor key={input.editorKey} initial={input.editorState} />;
  };
  let tree!: ReactTestRenderer;
  try {
    await act(() => {
      tree = create(<Composer value={original} />);
    });
    const replace = input.remountEditor;
    await act(() => replace(empty));
    // The host can render the cleared live draft while the submission is pending.
    await act(() => tree.update(<Composer value={empty} />));
    expect(tree.root.findByType("input").props.value).toBe(empty);
    await act(() => replace(original, message));
    expect(tree.root.findByType("input").props.value).toBe(original);
    expect(input.draft.read()).toBe(message);
  } finally {
    await act(() => tree?.unmount());
  }
});

test("assistant tool spacing does not invalidate unrelated subtrees on text edits", () => {
  const html = renderToString(
    <ChakraProvider value={psTheme}>
      <ChatMessage.Root from="assistant">
        <ChatMessage.Content from="assistant">
          <div data-chat-tool-invocations="" />
          <div>Response</div>
        </ChatMessage.Content>
      </ChatMessage.Root>
    </ChakraProvider>,
  );
  const rules = html.match(/[^{}]*data-chat-tool-invocations[^{}]*\{/g) ?? [];
  expect(rules.length).toBeGreaterThan(0);
  expect(rules.filter((rule) => rule.includes(":has("))).toEqual([]);
});
