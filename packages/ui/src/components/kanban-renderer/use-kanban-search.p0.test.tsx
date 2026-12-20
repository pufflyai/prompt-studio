import { expect, test } from "bun:test";
import { useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { useKanbanSearch } from "./use-kanban-search";

test("the search count follows the displayed page even when React defers local filtering", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const commits: string[] = [];
  const Board = ({ query, displayed }: { query: string; displayed: string }) => {
    const request = { search: query, offset: 0, limit: 50, fields: ["title"] };
    const { resultSearch } = useKanbanSearch({
      request,
      displayed: { ...request, search: displayed },
      onSearchChange() {},
    });
    useLayoutEffect(() => {
      commits.push(resultSearch);
    });
    return null;
  };
  let tree: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      tree = create(<Board query="" displayed="" />);
    });
    commits.length = 0;
    await act(async () => tree!.update(<Board query="First child" displayed="First child" />));
    expect(commits[0]).toBe("First child");
    await act(async () => tree!.update(<Board query="Second child" displayed="First child" />));
    expect(commits.at(-1)).toBe("First child");
  } finally {
    await act(async () => tree?.unmount());
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
