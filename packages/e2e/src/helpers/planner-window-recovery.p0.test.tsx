import { afterEach, beforeEach, expect, test } from "bun:test";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { RequestWindowControls } from "planner/testing";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

const originals = ["document", "window", "IS_REACT_ACT_ENVIRONMENT"].map(
  (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
);
beforeEach(() => {
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: Object.assign(new EventTarget(), {
      hidden: false,
      nodeType: 9,
      defaultView: globalThis,
      getElementById: () => null,
    }),
  });
  Object.defineProperty(globalThis, "window", { configurable: true, value: globalThis });
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { configurable: true, value: true });
});
afterEach(() => {
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

test("request paging keeps Previous after answering the only request on a later page", async () => {
  const moves: number[] = [];
  let tree: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      tree = create(
        <ChakraProvider value={psTheme}>
          <RequestWindowControls
            offset={25}
            move={(offset) => moves.push(offset)}
            result={{ total: 25, hasNext: false }}
          />
        </ChakraProvider>,
      );
    });
    const previous = tree!.root.findAllByType("button").find((button) => button.children.includes("Previous"));
    expect(previous).toBeDefined();
    await act(async () => previous!.props.onClick());
    expect(moves).toEqual([0]);
  } finally {
    await act(async () => tree?.unmount());
  }
});
