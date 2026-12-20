import { expect, test } from "bun:test";
import { previewTimelineMove } from "./timeline-preview";

test("moving a ticket between milestones previews its new track and order without changing the saved plan", () => {
  const item = (id: string) => ({ id, trackId: "design", dependencies: [], content: null });
  const sections = [
    { id: null, header: null, items: [item("a")] },
    { id: "launch", header: null, items: [item("b")] },
  ];
  const preview = previewTimelineMove(sections, "a", { sectionId: "launch", trackId: "dev", beforeId: "b" });
  expect(preview[0].items).toHaveLength(0);
  expect(preview[1].items.map(({ id }) => id)).toEqual(["a", "b"]);
  expect(preview[1].items[0].trackId).toBe("dev");
  expect(sections[0].items).toEqual([item("a")]);
});
