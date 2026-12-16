import { expect, test } from "bun:test";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { loadCollectionView } from "./load-collection-view";

test("a delayed collection loads once and uses the latest placement when it arrives", async () => {
  const view = ({ title }: { title: string }) => <output>{title}</output>;
  const pending = Promise.withResolvers<typeof view>();
  let reads = 0;
  const Collection = loadCollectionView(() => {
    reads++;
    return pending.promise;
  });
  const render = (title: string) => (
    <ChakraProvider value={psTheme}>
      <Collection title={title} />
    </ChakraProvider>
  );
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  let tree!: ReactTestRenderer;
  try {
    await act(async () => {
      tree = create(render("First"));
    });
    expect(tree.root.findAllByType("output")).toHaveLength(0);
    await act(async () => tree.update(render("Second")));
    await act(async () => pending.resolve(view));
    expect(tree.root.findByType("output").children).toEqual(["Second"]);
    await act(async () => tree.unmount());
    await act(async () => {
      tree = create(render("Third"));
    });
    expect(tree.root.findByType("output").children).toEqual(["Third"]);
    expect(reads).toBe(1);
  } finally {
    await act(async () => tree?.unmount());
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
