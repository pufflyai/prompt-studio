import { z } from "zod";
import {
  isActionLayout,
  isViewPresentation,
  type ViewNode,
  type ViewPresentation,
  viewParts,
} from "../extension-kernel/view-presentation";

const nativeKinds = Object.keys(viewParts).filter((kind) => kind !== "card") as ViewPresentation["kind"][];

// Describe the wire format for OpenAPI. Let the bounded validator traverse nested
// groups so that deeply nested input cannot exhaust the schema parser's stack.
const layoutSchema = z.array(
  z.union([
    z.string(),
    z.strictObject({
      direction: z.enum(["row", "column"]),
      children: z.array(z.unknown()).describe("Nested view parts or groups"),
    }),
  ]),
);

export const actionLayoutSchema: z.ZodType<ViewNode[]> = layoutSchema.refine(isActionLayout);

export const viewPresentationSchema: z.ZodType<ViewPresentation> = z
  .strictObject({
    kind: z.enum(nativeKinds),
    layout: layoutSchema,
    card: layoutSchema.optional(),
  })
  .refine(isViewPresentation);
