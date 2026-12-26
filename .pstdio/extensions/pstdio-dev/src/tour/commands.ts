import { defineCommand } from "@pstdio/sdk/extensions";
import { readTours, tourPayload } from "./model";

export const tourCommand = defineCommand({
  id: "tour.read",
  title: "Read the preview tours",
  cli: true,
  readOnly: true,
  run: () => tourPayload(readTours()),
});
