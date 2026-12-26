import { collectPages } from "@pstdio/sdk/client";
import { apiClient } from "@/features/api-client";

export const command = "list";
export const describe = "List available coding harnesses";

export const handler = async () => {
  const harnesses = await collectPages((page) => apiClient().agents.query(undefined, page));

  const rows = harnesses.map((harness) => ({
    Harness: harness.name,
    Id: harness.id,
    Installed: harness.availability.type === "INSTALLED" ? "yes" : "no",
    Problem: harness.availability.reason ?? "",
  }));

  console.table(rows);
};
