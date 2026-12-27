import { expect, test } from "bun:test";
import { ChakraProvider, psTheme, ScrollArea } from "@pstdio/ui";
import { createRef, Profiler } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { useTreeScrollRestoration } from "./tree-presentation-state";
import { TreeViewport } from "./tree-viewport";

test("cached rows restore scroll when their parent viewport attaches after the child layout effect", async () => {
  const scroll = createRef<HTMLDivElement>();
  const viewport = { scrollTop: 0 };
  const Rows = ({ owner, top }: { owner: string; top: number }) => {
    useTreeScrollRestoration(scroll, owner, undefined, top, false);
    return null;
  };
  const view = (owner: string, top: number) => (
    <div ref={scroll}>
      <Rows owner={owner} top={top} />
    </div>
  );
  const env = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const before = env.IS_REACT_ACT_ENVIRONMENT;
  env.IS_REACT_ACT_ENVIRONMENT = true;
  let tree: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      tree = create(view("tickets", 375), { createNodeMock: () => viewport });
    });
    expect(viewport.scrollTop).toBe(375);
    viewport.scrollTop = 216;
    act(() => tree!.update(view("tickets", 194)));
    expect(viewport.scrollTop).toBe(216);
    act(() => tree!.update(view("notes", 128)));
    expect(viewport.scrollTop).toBe(128);
  } finally {
    act(() => tree?.unmount());
    env.IS_REACT_ACT_ENVIRONMENT = before;
  }
});

test("scrolling deferred rows cannot overwrite the next cached tree's offset", () => {
  const env = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const before = env.IS_REACT_ACT_ENVIRONMENT;
  env.IS_REACT_ACT_ENVIRONMENT = true;
  let tree: ReactTestRenderer | undefined;
  const scrollRef = createRef<HTMLDivElement>();
  const levelTransition = { container: createRef<HTMLDivElement>(), onAnimationEnd() {} };
  const offsets = new Map([
    ["notes", 375],
    ["tickets", 128],
  ]);
  const commits: string[] = [];
  const view = (key: string) => (
    <ChakraProvider value={psTheme}>
      <Profiler
        id="tree"
        onRender={() => {
          if (!tree) return;
          const shown = tree.root.findByType("strong").children[0];
          commits.push(`${key}:${shown}`);
          if (shown !== key)
            tree.root.findByType(ScrollArea).props.viewportProps.onScroll?.({ currentTarget: { scrollTop: 700 } });
        }}
      >
        <TreeViewport
          scrollRef={scrollRef}
          levelTransition={levelTransition}
          deferRows={{ key, query: undefined }}
          onScroll={(top) => offsets.set(key, top)}
        >
          <strong>{key}</strong>
        </TreeViewport>
      </Profiler>
    </ChakraProvider>
  );
  try {
    act(() => {
      tree = create(view("notes"));
    });
    act(() => tree!.update(view("tickets")));
    expect(commits).toContain("tickets:notes");
    expect(offsets.get("tickets")).toBe(128);
    tree!.root.findByType(ScrollArea).props.viewportProps.onScroll({ currentTarget: { scrollTop: 88 } });
    expect(offsets.get("tickets")).toBe(88);
  } finally {
    act(() => tree?.unmount());
    env.IS_REACT_ACT_ENVIRONMENT = before;
  }
});
