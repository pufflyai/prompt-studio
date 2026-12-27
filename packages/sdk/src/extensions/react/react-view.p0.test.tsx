import { expect, test } from "bun:test";
import { packageAsset } from "pst-api-contracts/extension-kernel";
import { useState } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { defineReactView, defineView } from "../define-contribution";
import type { GuestHost } from "../guest-host";
import { createReactView, type ReactViewProps } from "./react-view";

test("React views declare the same entry, permissions and reference as existing isolated views", () => {
  const entry = packageAsset("./screen.tsx", import.meta.url);
  const capabilities: ["commands.query"] = ["commands.query"];
  const screen = defineReactView({ id: "items", title: "Items", entry, capabilities });
  expect(screen).toEqual(defineView({ id: "items", title: "Items", body: { kind: "webview", entry, capabilities } }));
});

test("React entries retain component state when host props change and release the subscription on disposal", async () => {
  type Props = { item: string };
  let value = { item: "first" };
  const listeners = new Set<(props: Props) => void>();
  const store = {
    get: () => value,
    subscribe(fn: (props: Props) => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
  const host = { onEvent: () => () => {} } as unknown as GuestHost;
  const Screen = ({ props }: ReactViewProps<Props>) => {
    const [count, increment] = useState(0);
    return (
      <button type="button" onClick={() => increment(count + 1)}>
        {props.item} {count}
      </button>
    );
  };
  let tree!: ReactTestRenderer;
  const view = createReactView(Screen, () => ({
    render: (node) => {
      tree = create(node);
    },
    unmount: () => tree.unmount(),
  }));
  let dispose: (() => void) | undefined;
  await act(async () => {
    dispose = (await view.mount({} as HTMLElement, host, store)) || undefined;
  });
  expect(tree.root.findByType("button").children.join("")).toBe("first 0");
  await act(async () => {
    tree.root.findByType("button").props.onClick();
  });
  await act(async () => {
    value = { item: "second" };
    for (const listener of listeners) listener(value);
  });
  expect(tree.root.findByType("button").children.join("")).toBe("second 1");
  await act(async () => {
    dispose?.();
  });
  expect(listeners.size).toBe(0);
});
