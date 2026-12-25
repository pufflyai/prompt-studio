import { defineCommand } from "@pstdio/sdk/extensions";
import { readTours } from "./model";

export const tourCommand = defineCommand({
  id: "tour.read",
  title: "Read the preview tours",
  cli: true,
  readOnly: true,
  run: () => readTours(),
});
