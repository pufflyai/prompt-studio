import { queryOptions } from "@tanstack/react-query";
import { getRuntimeApiClient } from "@/lib/api";
import { getRuntimeCollections } from "@/lib/sync/collections";

export const cloudPreferencesQuery = (runtime = getRuntimeCollections()) =>
  queryOptions({
    queryKey: ["cloud-preferences", String(runtime.id)],
    queryFn: ({ signal }) => getRuntimeApiClient(runtime).account.cloudPreferences({ signal }),
  });
