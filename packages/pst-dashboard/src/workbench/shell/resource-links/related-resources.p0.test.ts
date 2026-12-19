import { expect, test } from "bun:test";
import { groupResourceRows, resourceGroupLabel } from "./related-resources";
import type { RelatedResourceRow } from "./use-resource-link-rows";

test("saved links use one group per type regardless of direction and provider", () => {
  const source = { type: "design", id: "a" };
  const row = (type: string, extensionId: string, incoming = false): RelatedResourceRow => {
    const resource = { type, id: "1", extensionId };
    return {
      candidate: { resource },
      incoming,
      edge: incoming ? { source: resource, target: source } : { source, target: resource },
    };
  };
  const file = row("design-file", "provider.one");
  const incoming = row("design-file", "provider.two", true);
  file.candidate.group = "Fichier";
  expect(resourceGroupLabel("design-file", [file])).toBe("Fichier");
  incoming.candidate.group = "Asset";
  expect(resourceGroupLabel("design-file", [file, incoming])).toBe("design file");
  expect(resourceGroupLabel("status", [row("status", "owner")])).toBe("status");
  const ticket = row("ticket", "other");
  expect(groupResourceRows([file, ticket, incoming, { ...ticket, pending: "pending" }])).toEqual([
    ["design-file", [file, incoming]],
    ["ticket", [ticket]],
  ]);
});
