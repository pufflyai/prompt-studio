import { defineCommand, defineExtension } from "@pstdio/sdk/extensions";
import { schema, search } from "./contract";
import { items, title } from "./data";

export default defineExtension({
  commands: [
    defineCommand({
      id: "find",
      title,
      params: schema,
      implements: [search],
      readOnly: true,
      run: (_, { query }) => items.filter((item) => item.includes(query)),
    }),
  ],
});
