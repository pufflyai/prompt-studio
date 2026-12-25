import { expect, test } from "bun:test";
import { createRef } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { useTreeScrollRestoration } from "./tree-presentation-state";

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
