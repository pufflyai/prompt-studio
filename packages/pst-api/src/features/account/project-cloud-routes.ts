import { isAbsolute } from "node:path";
import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import {
  cloudProjectDeletionSchema,
  deleteCloudProjectInputSchema,
  downloadCloudProjectInputSchema,
  downloadCloudProjectResultSchema,
  localRemovalConflictSchema,
  localRemovalPreflightSchema,
  nativeCloudProjectCatalogSchema,
  removeLocalProjectInputSchema,
  removeLocalProjectResultSchema,
} from "pstdio-api-contracts";
import { expandHomePath } from "pstdio-paths";
import { identitySchema } from "pstdio-sync-contracts";
import { apiLogger } from "../../lib/logger";
import { LocalRemovalPending } from "../../services/account/local-project-removal";
import type { createNativeAccount } from "../../services/account/native-account";
import type { AppBindings } from "../../types";
import { chosenFolderExists } from "../projects/chosen-project-folder";
import {
  expectedAccountQuery,
  expectedCopyDeviceQuery,
  readExpectedAccount,
  readExpectedCopyDevice,
} from "./read-identity";

const tags = ["Account"];
const params = z.object({ id: z.string().min(1) });
const copyOwnerQuery = expectedCopyDeviceQuery
  .safeExtend(expectedAccountQuery.shape)
  .refine(
    ({ accountId, managerOrigin }) => Boolean(accountId) === Boolean(managerOrigin),
    "An expected account needs its manager origin",
  );
const catalogQuery = expectedCopyDeviceQuery.safeExtend({ accountId: identitySchema.optional() });
const response = <T extends z.ZodType>(description: string, schema: T) => ({
  description,
  content: { "application/json": { schema } },
});
const unavailable = response("Account request unavailable.", z.object({ error: z.string() }));

export const registerCloudProjectRoutes = (
  routes: OpenAPIHono<AppBindings>,
  account: ReturnType<typeof createNativeAccount>,
) => {
  routes.openapi(
    createRoute({
      method: "get",
      path: "/account/projects",
      tags,
      request: { query: catalogQuery },
      responses: {
        200: response("Known cloud projects and outstanding deletions.", nativeCloudProjectCatalogSchema),
        400: unavailable,
      },
    }),
    async (c) => {
      const query = c.req.valid("query");
      return c.json(await account.catalogProjects(query.accountId, readExpectedCopyDevice(query)), 200);
    },
  );
  routes.openapi(
    createRoute({
      method: "get",
      path: "/account/projects/{id}/local-removal",
      tags,
      request: { params, query: expectedCopyDeviceQuery },
      responses: {
        200: response("Local project cleanup and upload certainty.", localRemovalPreflightSchema),
        400: unavailable,
        404: response("Downloaded cloud project not found.", z.object({ error: z.string() })),
      },
    }),
    async (c) => {
      const preflight = await account.inspectLocalRemoval(
        c.req.valid("param").id,
        readExpectedCopyDevice(c.req.valid("query")),
      );
      return preflight ? c.json(preflight, 200) : c.json({ error: "Downloaded cloud project not found" }, 404);
    },
  );
  routes.openapi(
    createRoute({
      method: "post",
      path: "/account/projects/{id}/remove-local",
      tags,
      request: {
        params,
        body: { required: true, content: { "application/json": { schema: removeLocalProjectInputSchema } } },
      },
      responses: {
        200: response("Local copy removed.", removeLocalProjectResultSchema),
        409: response("Confirm that this device may discard unsynced changes.", localRemovalConflictSchema),
        503: response("Local cleanup can be retried.", z.object({ error: z.string() })),
        404: response("Downloaded cloud project not found.", z.object({ error: z.string() })),
        400: unavailable,
      },
    }),
    async (c) => {
      const id = c.req.valid("param").id;
      try {
        const result = await account.removeLocalProject(id, c.req.valid("json"));
        if (!result) return c.json({ error: "Downloaded cloud project not found" }, 404);
        if ("conflict" in result)
          return c.json(
            {
              code: "project_local_removal_discard_required" as const,
              error: "Confirm that this device may discard unsynced changes.",
              details: result.conflict,
            },
            409,
          );
        return c.json(result.removed, 200);
      } catch (error) {
        if (!(error instanceof LocalRemovalPending)) throw error;
        apiLogger.warn(
          { event: "account.local_removal.incomplete", projectId: id, error },
          "Local project cleanup needs a retry",
        );
        return c.json({ error: error.message }, 503);
      }
    },
  );
  routes.openapi(
    createRoute({
      method: "post",
      path: "/account/projects/{id}/download",
      tags,
      request: {
        params,
        query: copyOwnerQuery,
        body: { required: false, content: { "application/json": { schema: downloadCloudProjectInputSchema } } },
      },
      responses: {
        200: response("The cloud project is downloaded.", downloadCloudProjectResultSchema),
        202: response("Cloud project download accepted.", downloadCloudProjectResultSchema),
        400: unavailable,
      },
    }),
    async (c) => {
      const query = c.req.valid("query");
      const chosen = (c.req.valid("json") as { folder?: string } | undefined)?.folder;
      const folder = chosen === undefined ? undefined : expandHomePath(chosen);
      if (folder !== undefined && !isAbsolute(folder)) return c.json({ error: "Choose an absolute folder path." }, 400);
      if (folder !== undefined && (await chosenFolderExists(folder)))
        return c.json({ error: "This folder already exists. Choose a new folder." }, 400);
      const result = await account.downloadCloudProject(
        c.req.valid("param").id,
        readExpectedAccount(query),
        readExpectedCopyDevice(query),
        folder,
      );
      return result.presence === "downloaded" ? c.json(result, 200) : c.json(result, 202);
    },
  );
  routes.openapi(
    createRoute({
      method: "get",
      path: "/account/projects/{id}/deletion",
      tags,
      request: {
        params,
        query: copyOwnerQuery,
      },
      responses: {
        200: response("Authoritative deletion status.", cloudProjectDeletionSchema),
        400: unavailable,
        404: response("No deletion for this cloud project.", z.object({ error: z.string() })),
      },
    }),
    async (c) => {
      const query = c.req.valid("query");
      const status = await account.cloudProjectDeletion(
        c.req.valid("param").id,
        c.req.raw.signal,
        readExpectedAccount(query),
        readExpectedCopyDevice(query),
      );
      return status ? c.json(status, 200) : c.json({ error: "No deletion for this cloud project" }, 404);
    },
  );
  routes.openapi(
    createRoute({
      method: "post",
      path: "/account/projects/{id}/delete-cloud",
      tags,
      request: {
        params,
        body: { required: true, content: { "application/json": { schema: deleteCloudProjectInputSchema } } },
      },
      responses: {
        200: response("Permanent cloud deletion completed.", cloudProjectDeletionSchema),
        202: response("Permanent cloud deletion accepted.", cloudProjectDeletionSchema),
        400: unavailable,
      },
    }),
    async (c) => {
      const status = await account.deleteCloudProject(c.req.valid("param").id, c.req.valid("json"), c.req.raw.signal);
      return status.state === "completed" ? c.json(status, 200) : c.json(status, 202);
    },
  );
};
