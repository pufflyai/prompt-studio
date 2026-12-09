import { createHmac, timingSafeEqual } from "node:crypto";
import {
  decodeExtensionWebviewSegment,
  EXTENSION_WEBVIEW_PATH_PREFIX,
  parseExtensionWebviewPath,
} from "pstdio-api-contracts/extension-host";

import { readWebviewSigningKey } from "./webview-signing-key";

const READ_ONLY_METHODS = new Set(["GET", "HEAD"]);
const CAPABILITY_PATH = /\/v1\/extensions\/webviews\/[^/\s?#]+/g;

// Artifact URLs are short-lived: report pages re-request a URL from the bridge
// when one expires, so a leaked URL stops working quickly.
const ARTIFACT_URL_TTL_SECONDS = 10 * 60;

export interface ExtensionWebviewScope {
  installedExtensionId: string;
  webviewId: string;
}

export interface ExtensionWebviewArtifactRequest {
  projectId: string;
  mountId: string;
  artifactPath: string;
}

export type AuthorizedExtensionWebviewRequest =
  | (ExtensionWebviewScope & { kind: "runtime"; revision?: string })
  | (ExtensionWebviewScope & { kind: "stylesheet"; revision?: string })
  | (ExtensionWebviewScope & { assetPath: string; kind: "asset"; revision?: string })
  | (ExtensionWebviewScope & ExtensionWebviewArtifactRequest & { kind: "artifact" });

export interface ExtensionWebviewAccess {
  artifactUrl: (scope: ExtensionWebviewScope, request: ExtensionWebviewArtifactRequest) => string;
  assetUrl: (scope: ExtensionWebviewScope, assetPath: string, revision?: string | null) => string;
  authorize: (request: Request) => AuthorizedExtensionWebviewRequest | null;
  redactPath: (path: string) => string;
  runtimeUrl: (scope: ExtensionWebviewScope, revision?: string | null) => string;
  stylesheetUrl: (scope: ExtensionWebviewScope, revision?: string | null) => string;
}

export type ExtensionWebviewUrlIssuer = Pick<ExtensionWebviewAccess, "assetUrl" | "runtimeUrl" | "stylesheetUrl">;

interface CreateExtensionWebviewAccessInput {
  /** Deterministic test seam. Production callers must let the service create its key. */
  signingKey?: Uint8Array;
  /** Deterministic clock seam for artifact URL expiry tests. Returns epoch milliseconds. */
  now?: () => number;
}

const capabilityMatches = (candidate: string, expected: string) => {
  const candidateBytes = Buffer.from(candidate);
  const expectedBytes = Buffer.from(expected);
  return candidateBytes.length === expectedBytes.length && timingSafeEqual(candidateBytes, expectedBytes);
};

const encodeAssetPath = (assetPath: string) =>
  assetPath.replace(/^\/+/, "").split("/").map(encodeURIComponent).join("/");

export const withWebviewAssetRevision = (path: string, revision?: string | null) =>
  revision ? `${path}?h=${encodeURIComponent(revision)}` : path;

export const createExtensionWebviewAccess = (input: CreateExtensionWebviewAccessInput = {}): ExtensionWebviewAccess => {
  const signingKey = Buffer.from(input.signingKey ?? readWebviewSigningKey());
  const now = input.now ?? Date.now;

  const capabilityFor = (scope: ExtensionWebviewScope, revision = "") =>
    createHmac("sha256", signingKey)
      .update(scope.installedExtensionId)
      .update("\0")
      .update(scope.webviewId)
      .update("\0")
      .update(revision)
      .digest("base64url");

  // Artifact capabilities sign the full grant (mount, path, project, expiry), so a
  // webview asset URL never authorizes artifact reads and the other way around.
  const artifactCapabilityFor = (
    scope: ExtensionWebviewScope,
    request: ExtensionWebviewArtifactRequest,
    expiresAt: number,
  ) =>
    createHmac("sha256", signingKey)
      .update("artifact")
      .update("\0")
      .update(scope.installedExtensionId)
      .update("\0")
      .update(scope.webviewId)
      .update("\0")
      .update(String(expiresAt))
      .update("\0")
      .update(request.projectId)
      .update("\0")
      .update(request.mountId)
      .update("\0")
      .update(request.artifactPath)
      .digest("base64url");

  const scopePath = (scope: ExtensionWebviewScope) =>
    `${encodeURIComponent(scope.installedExtensionId)}/${encodeURIComponent(scope.webviewId)}`;

  const basePath = (scope: ExtensionWebviewScope, revision?: string | null) =>
    `${EXTENSION_WEBVIEW_PATH_PREFIX}${capabilityFor(scope, revision ?? "")}/${scopePath(scope)}${revision ? `/revisions/${encodeURIComponent(revision)}` : ""}`;

  const authorizeArtifact = (
    capability: string,
    scope: ExtensionWebviewScope,
    segments: string[],
  ): AuthorizedExtensionWebviewRequest | null => {
    const [expiresAtText, encodedProjectId, encodedMountId, ...artifactPathParts] = segments;
    if (!expiresAtText || !encodedProjectId || !encodedMountId || artifactPathParts.length === 0) return null;

    const expiresAt = Number(expiresAtText);
    if (!Number.isInteger(expiresAt)) return null;

    const projectId = decodeExtensionWebviewSegment(encodedProjectId);
    const mountId = decodeExtensionWebviewSegment(encodedMountId);
    const artifactPath = decodeExtensionWebviewSegment(artifactPathParts.join("/"));
    if (!projectId || !mountId || !artifactPath) return null;

    const request = { artifactPath, mountId, projectId };
    if (!capabilityMatches(capability, artifactCapabilityFor(scope, request, expiresAt))) return null;
    if (expiresAt * 1000 <= now()) return null;

    return { ...scope, ...request, kind: "artifact" as const };
  };

  const authorizeAsset = (
    capability: string,
    scope: ExtensionWebviewScope,
    resource: string,
    segments: string[],
    revision?: string,
  ): AuthorizedExtensionWebviewRequest | null => {
    if (!capabilityMatches(capability, capabilityFor(scope, revision))) return null;

    if ((resource === "runtime" || resource === "stylesheet") && segments.length === 0) {
      return { ...scope, kind: resource, ...(revision ? { revision } : {}) };
    }
    if (resource !== "assets" || segments.length === 0) return null;

    const assetPath = decodeExtensionWebviewSegment(segments.join("/"));
    if (!assetPath) return null;
    return { ...scope, assetPath, kind: "asset" as const, ...(revision ? { revision } : {}) };
  };

  const authorize = (request: Request) => {
    if (!READ_ONLY_METHODS.has(request.method)) return null;

    const parsed = parseExtensionWebviewPath(new URL(request.url).pathname);
    if (!parsed) return null;

    if (parsed.resource === "artifacts") return authorizeArtifact(parsed.capability, parsed.scope, parsed.rest);
    if (parsed.resource === "revisions") {
      const [encodedRevision, resource, ...rest] = parsed.rest;
      const revision = encodedRevision && decodeExtensionWebviewSegment(encodedRevision);
      if (!revision || !resource) return null;
      return authorizeAsset(parsed.capability, parsed.scope, resource, rest, revision);
    }
    return authorizeAsset(parsed.capability, parsed.scope, parsed.resource, parsed.rest);
  };

  return {
    artifactUrl: (scope, request) => {
      const expiresAt = Math.floor(now() / 1000) + ARTIFACT_URL_TTL_SECONDS;
      const capability = artifactCapabilityFor(scope, request, expiresAt);
      const grantPath = `${expiresAt.toString()}/${encodeURIComponent(request.projectId)}/${encodeURIComponent(request.mountId)}`;
      return `${EXTENSION_WEBVIEW_PATH_PREFIX}${capability}/${scopePath(scope)}/artifacts/${grantPath}/${encodeAssetPath(request.artifactPath)}`;
    },
    assetUrl: (scope, assetPath, revision) => `${basePath(scope, revision)}/assets/${encodeAssetPath(assetPath)}`,
    authorize,
    redactPath: (path) => path.replaceAll(CAPABILITY_PATH, "/v1/extensions/webviews/[Redacted]"),
    runtimeUrl: (scope, revision) => `${basePath(scope, revision)}/runtime`,
    stylesheetUrl: (scope, revision) => `${basePath(scope, revision)}/stylesheet`,
  };
};
