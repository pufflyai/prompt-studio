import type { MarmaladeLayer, MarmaladeState } from "./marmalade.types";

const layer = (input: Pick<MarmaladeLayer, "id" | "name" | "kind"> & Partial<MarmaladeLayer>) => ({
  visible: true,
  locked: false,
  x: 0,
  y: 0,
  width: 1200,
  height: 810,
  opacity: 1,
  ...input,
});

export const marmaladeSampleId = "great-wave";

/** The bundled sample. Its saved records hold only the fields people changed. */
export const createMarmaladeState = () => {
  const state: MarmaladeState = {
    document: {
      id: marmaladeSampleId,
      title: "Great Wave",
      width: 1200,
      height: 810,
      layers: [
        layer({ id: "caption", name: "Caption", kind: "group", x: 60, y: 600, width: 680, height: 150 }),
        layer({
          id: "title",
          name: "Title",
          kind: "text",
          parentId: "caption",
          x: 85,
          y: 620,
          width: 630,
          height: 62,
          text: "The Great Wave",
          fontSize: 48,
        }),
        layer({
          id: "credit",
          name: "Credit",
          kind: "text",
          parentId: "caption",
          x: 85,
          y: 690,
          width: 630,
          height: 38,
          text: "Katsushika Hokusai · c. 1831 · public domain",
          fontSize: 23,
        }),
        layer({
          id: "card",
          name: "Caption Card",
          kind: "shape",
          parentId: "caption",
          x: 60,
          y: 600,
          width: 680,
          height: 150,
          opacity: 0.9,
        }),
        layer({ id: "artwork", name: "Great Wave", kind: "image", locked: true }),
      ],
    },
    selectedIds: ["title"],
    tool: "move",
    zoom: 1,
    pan: { x: 0, y: 0 },
  };
  return state;
};

/** A new document starts on a filled artboard with the brush in hand. */
export const createBlankMarmaladeState = (id: string, title: string) => {
  const state: MarmaladeState = {
    document: { id, title, width: 1200, height: 800, background: "#ffffff", layers: [] },
    selectedIds: [],
    tool: "brush",
    zoom: 1,
    pan: { x: 0, y: 0 },
  };
  return state;
};
