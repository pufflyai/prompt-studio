import { contractRef, params } from "@pstdio/sdk/extensions";

export const schema = { query: params.text({ required: true }) };
export const search = contractRef.forExtension({ publisher: "example", name: "dashboard" })<
  { query: string },
  string[]
>("data-source.query", { schema });
