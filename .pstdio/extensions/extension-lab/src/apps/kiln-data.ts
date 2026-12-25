export type KilnVector = [number, number, number];

export interface KilnObject {
  id: string;
  name: string;
  icon: string;
  color: string;
  position: KilnVector;
  positionKeys: { frame: number; position: KilnVector }[];
  /** Degrees around each axis. */
  rotation: KilnVector;
  scale: KilnVector;
  roughness: number;
  metalness: number;
}

/** What an edit can change. */
export type KilnObjectValues = Omit<KilnObject, "id" | "name" | "icon">;

const clay = { rotation: [0, 14, 0], scale: [1, 1, 1], roughness: 0.39, metalness: 0.1 } satisfies Partial<KilnObject>;

// The still life from the UI Core showcase: three clay shapes, with the sphere bouncing once per loop.
export const kilnObjects: KilnObject[] = [
  {
    ...clay,
    id: "cube",
    name: "Cube",
    icon: "Box",
    color: "#e5bc9b",
    position: [-1.6, 1, 0],
    positionKeys: [],
    rotation: [0, -17, 0],
  },
  {
    ...clay,
    id: "sphere",
    name: "Sphere",
    icon: "Circle",
    color: "#94acbd",
    position: [1.2, 0.93, 0.6],
    positionKeys: [
      { frame: 60, position: [1.2, 1.9, 0.6] },
      { frame: 120, position: [1.2, 0.93, 0.6] },
    ],
  },
  { ...clay, id: "ring", name: "Ring", icon: "Torus", color: "#d58157", position: [0.3, 1.92, -1.7], positionKeys: [] },
];
