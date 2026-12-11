export type KilnVector = [number, number, number];

export interface KilnObject {
  id: string;
  name: string;
  icon: string;
  color: string;
  position: KilnVector;
  positionKeys: { frame: number; position: KilnVector }[];
}

// The still life from the UI Core showcase: three clay shapes, with the sphere bouncing once per loop.
export const kilnObjects: KilnObject[] = [
  { id: "cube", name: "Cube", icon: "Box", color: "#e5bc9b", position: [-1.6, 1, 0], positionKeys: [] },
  {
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
  { id: "ring", name: "Ring", icon: "Torus", color: "#d58157", position: [0.3, 1.92, -1.7], positionKeys: [] },
];
