import { expect, jest, test } from "bun:test";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench } from "../../model";
import { useWorkbenchCommandPaletteResourceEntries } from "./command-palette-resources";

test("resource search completes while parent renders replace the close callback", async () => {
  const workbench = createWorkbench();
  const title = "Isolation first";
  const queries: string[] = [];
  const closed: number[] = [];
  workbench.commandPaletteResources.registerProvider({
    id: "notes",
    title: "Notes",
    query: async ({ query }) => {
      queries.push(query);
      return query === title ? [{ id: "first", label: title, description: "Synced", activate: () => {} }] : [];
    },
  });
  const Search = ({ onClose }: { onClose: () => void }) => {
    const entries = useWorkbenchCommandPaletteResourceEntries({ workbench, query: title, open: true, onClose });
    return entries.map(({ id, label, description, onActivate }) => (
      <button key={id} type="button" onClick={onActivate}>
        {label}
        {description}
      </button>
    ));
  };
  const render = (revision: number) => <Search onClose={() => closed.push(revision)} />;
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  let tree: ReactTestRenderer | undefined;
  jest.useFakeTimers();
  try {
    await act(async () => {
      tree = create(render(0));
    });
    for (const revision of [1, 2, 3, 4]) {
      await act(async () => {
        jest.advanceTimersByTime(50);
        tree!.update(render(revision));
      });
    }
    expect(queries).toEqual([title]);
    const result = tree!.root.findByType("button");
    expect(result.children).toEqual([title]);
    await act(async () => {
      jest.advanceTimersByTime(150);
      result.props.onClick();
    });
    expect(queries).toEqual([title]);
    expect(closed).toEqual([4]);
  } finally {
    try {
      await act(async () => tree?.unmount());
    } finally {
      jest.useRealTimers();
      environment.IS_REACT_ACT_ENVIRONMENT = previous;
      await workbench.dispose();
    }
  }
});

test("the refresh timer lets a slow resource search finish", async () => {
  const workbench = createWorkbench();
  const slow = Promise.withResolvers<void>();
  let calls = 0;
  let label: React.ReactNode;
  workbench.commandPaletteResources.registerProvider({
    id: "builds",
    title: "Builds",
    query: async () => {
      if (++calls > 1) await slow.promise;
      return [
        {
          id: "run",
          label: calls === 1 ? "Running" : "Done",
          target: { kind: "href", href: "https://example.org/run" },
          indicator: { icon: "timer" },
          activate() {},
        },
      ];
    },
  });
  const Search = () => {
    label = useWorkbenchCommandPaletteResourceEntries({ workbench, query: "", open: true, onClose() {} })[0]?.label;
    return null;
  };
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  let tree: ReactTestRenderer | undefined;
  jest.useFakeTimers();
  try {
    await act(async () => {
      tree = create(<Search />);
    });
    for (const ms of [150, 30000, 150, 30000, 150])
      await act(async () => {
        jest.advanceTimersByTime(ms);
      });
    expect(calls).toBe(2);
    await act(async () => slow.resolve());
    expect(label).toBe("Done");
  } finally {
    slow.resolve();
    await act(async () => tree?.unmount());
    jest.useRealTimers();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
    await workbench.dispose();
  }
});
