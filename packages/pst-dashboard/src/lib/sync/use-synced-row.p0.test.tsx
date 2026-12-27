import { expect, test } from "bun:test";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { apiClientOptions } from "../api";
import { releaseRuntimeCollections, retainRuntimeCollections } from "./collections";
import { useSyncedRow } from "./use-synced-row";

test("a keyed reader follows selection, late sync, replacement and deletion without unrelated renders", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const connection = apiClientOptions();
  const owner = retainRuntimeCollections(connection);
  const writer = owner.getWriter("workspaces")!;
  let renders = 0;
  const Label = ({ id }: { id?: string }) => {
    const row = useSyncedRow("workspaces", id);
    renders++;
    return <span>{String(row?.name ?? "empty")}</span>;
  };
  let root!: ReactTestRenderer;
  try {
    await act(async () => {
      root = create(<Label id="one" />);
    });
    expect(root.root.findByType("span").children[0]).toBe("empty");
    await act(async () => writer.upsert({ id: "one", name: "One" }));
    expect(root.root.findByType("span").children[0]).toBe("One");
    const count = renders;
    await act(async () => writer.upsert({ id: "two", name: "Two" }));
    expect(renders).toBe(count);
    await act(async () => root.update(<Label id="two" />));
    expect(root.root.findByType("span").children[0]).toBe("Two");
    await act(async () => writer.truncateAndWrite([{ id: "two", name: "Updated" }]));
    expect(root.root.findByType("span").children[0]).toBe("Updated");
    await act(async () => writer.remove("two"));
    expect(root.root.findByType("span").children[0]).toBe("empty");
    await act(async () => root.update(<Label />));
    await act(async () => writer.upsert({ id: "two", name: "Other" }));
    expect(root.root.findByType("span").children[0]).toBe("empty");
  } finally {
    await act(async () => root?.unmount());
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
    await releaseRuntimeCollections(connection);
  }
});
