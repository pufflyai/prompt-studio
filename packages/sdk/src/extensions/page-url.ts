import {
  type PageUrlDefinition as HostPageUrlDefinition,
  type ParsedWorkbenchPageUrl as HostParsedWorkbenchPageUrl,
  isWorkbenchProjectUrl as hostIsWorkbenchProjectUrl,
  parsePageUrl as hostParsePageUrl,
  parseWorkbenchPageUrl as hostParseWorkbenchPageUrl,
  serializePageUrl as hostSerializePageUrl,
  serializeWorkbenchPageUrl as hostSerializeWorkbenchPageUrl,
} from "pst-api-contracts/extension-kernel";

/** @deprecated Host-only. Hosts import `serializeWorkbenchPageUrl` from `pst-api-contracts`. */
export const serializeWorkbenchPageUrl = hostSerializeWorkbenchPageUrl;

/** @deprecated Host-only. Hosts import `isWorkbenchProjectUrl` from `pst-api-contracts`. */
export const isWorkbenchProjectUrl = hostIsWorkbenchProjectUrl;

/** @deprecated Host-only. Hosts import `parseWorkbenchPageUrl` from `pst-api-contracts`. */
export const parseWorkbenchPageUrl = hostParseWorkbenchPageUrl;

/** @deprecated Host-only. Hosts import `serializePageUrl` from `pst-api-contracts`. */
export const serializePageUrl = hostSerializePageUrl;

/** @deprecated Host-only. Hosts import `parsePageUrl` from `pst-api-contracts`. */
export const parsePageUrl = hostParsePageUrl;

/** @deprecated Host-only. Hosts import `PageUrlDefinition` from `pst-api-contracts`. */
export type PageUrlDefinition = HostPageUrlDefinition;

/** @deprecated Host-only. Hosts import `ParsedWorkbenchPageUrl` from `pst-api-contracts`. */
export type ParsedWorkbenchPageUrl = HostParsedWorkbenchPageUrl;
