import { motionCanvas } from "../../canvas-study";
import Scene from "./scene";
import study from "./study.json";

export default {
  ...motionCanvas(study, Scene),
  title: "UI V1/Design system/Patterns/Motion/Workbench/Tab closing and sizing",
};
export const Instant = { args: { preset: "instant" } };
export const Subtle = { args: { preset: "subtle" } };
