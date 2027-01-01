import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createMemoryRecentHarnessStorage, readRecentHarnessSelection } from "./recent-harness-param";
import { usePresetChoice } from "./use-preset-choice";

test("each project and form remembers a profile by ID or a concrete model, and explicit edits win", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previousAct = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const storage = createMemoryRecentHarnessStorage();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { ...storage, removeItem: (key: string) => storage.setItem(key, "") },
  });
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  const profile = { id: "light", name: "Light", harnessId: "code", model: "small", instructions: "Short answers." };
  const key = ["harness-presets", "project"];
  client.setQueryData(key, [profile]);
  client.setQueryData(["harness-presets", "another"], [profile]);
  let state: ReturnType<typeof usePresetChoice>;
  const changes: unknown[] = [];
  const Field = ({ project, command, value }: { project: string; command: string; value?: string }) => {
    state = usePresetChoice(project, {
      commandId: command || undefined,
      harness: command ? undefined : { presentation: "chat" },
      entry: { key: "model", type: "harness", label: "Model" },
      disabled: false,
      value,
      onChange: (next) => changes.push(JSON.parse(String(next))),
    });
    return null;
  };
  let renderer: ReactTestRenderer | undefined;
  const open = async (command: string, project = "project", value?: string) => {
    await act(async () => renderer?.unmount());
    await act(async () => {
      renderer = create(
        <QueryClientProvider client={client}>
          <Field project={project} command={command} value={value} />
        </QueryClientProvider>,
      );
    });
    return state;
  };
  try {
    const first = await open("cleanup");
    await act(async () => first.menu.onPresetChange("light"));
    expect(changes.at(-1)).toEqual({ harnessId: "code", model: "small", instructions: "Short answers." });
    expect((await open("review")).selected).toBeUndefined();
    expect((await open("cleanup", "another")).selected).toBeUndefined();
    expect((await open("cleanup", "project", '{"harnessId":"explicit"}')).selected).toBeUndefined();
    client.setQueryData(key, [{ ...profile, model: "updated" }]);
    const restored = await open("cleanup");
    expect(restored.selected?.name).toBe("Light");
    expect(changes.at(-1)).toEqual({ harnessId: "code", model: "updated", instructions: "Short answers." });
    await act(async () => restored.chooseModel("code", "manual"));
    const manual = await open("cleanup");
    expect(manual.selected).toBeUndefined();
    expect(readRecentHarnessSelection(manual.scope)).toMatchObject({ harnessId: "code", model: "manual" });
    expect(readRecentHarnessSelection((await open("review")).scope)).toBeUndefined();
    const chat = await open("");
    await act(async () => chat.menu.onPresetChange("light"));
    const snapshot = JSON.stringify(
      Object.fromEntries(Object.entries(changes.at(-1) as Record<string, unknown>).reverse()),
    );
    expect((await open("")).selected?.name).toBe("Light");
    expect((await open("", "project", snapshot)).selected?.name).toBe("Light");
    client.setQueryData(key, [profile]);
    const oldDraft = await open("", "project", snapshot);
    expect(oldDraft.selected).toBeUndefined();
    expect(oldDraft.model).toBe("updated");
  } finally {
    await act(async () => renderer?.unmount());
    client.clear();
    environment.IS_REACT_ACT_ENVIRONMENT = previousAct;
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
