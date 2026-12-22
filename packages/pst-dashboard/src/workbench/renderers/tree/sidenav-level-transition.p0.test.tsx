import { expect, test } from "bun:test";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { sidenavLevelDirection, useLevelTransition } from "./sidenav-level-transition";

test("entering a deeper level slides in from the end edge and leaving slides back", () => {
  expect(sidenavLevelDirection(0, 1)).toBe("enter");
  expect(sidenavLevelDirection(2, 1)).toBe("leave");
  expect(sidenavLevelDirection(1, 1)).toBeUndefined();
});

test("a level slide waits for the new rows, plays once, and ignores animations bubbling from rows", () => {
  let transition: ReturnType<typeof useLevelTransition> | undefined;
  const Probe = (props: { depth: number; loading: boolean; reduced?: boolean }) => {
    transition = useLevelTransition(props.depth, props.loading, props.reduced);
    return null;
  };
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  let tree: ReactTestRenderer | undefined;
  try {
    act(() => {
      tree = create(<Probe depth={0} loading={false} />);
    });
    expect(transition?.direction).toBeUndefined();

    // The new level is still loading: nothing slides yet.
    act(() => tree!.update(<Probe depth={1} loading />));
    expect(transition?.direction).toBeUndefined();
    act(() => tree!.update(<Probe depth={1} loading={false} />));
    expect(transition?.direction).toBe("enter");

    const self = {};
    act(() => transition!.onAnimationEnd({ target: {} as never, currentTarget: self as never }));
    expect(transition?.direction).toBe("enter");
    act(() => transition!.onAnimationEnd({ target: self as never, currentTarget: self as never }));
    expect(transition?.direction).toBeUndefined();

    // Rows that are already loaded slide back immediately.
    act(() => tree!.update(<Probe depth={0} loading={false} />));
    expect(transition?.direction).toBe("leave");
    expect(transition?.depth).toBe(0);

    // A media preference change must cancel the current slide and any queued one.
    act(() => tree!.update(<Probe depth={0} loading={false} reduced />));
    expect(transition?.direction).toBeUndefined();
    act(() => tree!.update(<Probe depth={1} loading reduced />));
    act(() => tree!.update(<Probe depth={1} loading={false} />));
    expect(transition?.direction).toBeUndefined();
    act(() => tree!.update(<Probe depth={2} loading={false} />));
    expect(transition?.direction).toBe("enter");
    act(() => tree!.update(<Probe depth={3} loading />));
    expect(transition?.direction).toBeUndefined();
    act(() => tree!.update(<Probe depth={3} loading={false} />));
    expect(transition?.direction).toBe("enter");
  } finally {
    act(() => tree?.unmount());
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
