import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import {
  channelError,
  type GrantSubject,
  issueOutboundGrant,
  ownerPrincipal,
  requireTaskAuthority,
  revokeOutboundGrant,
} from "./authorization";
import { channelsChanged } from "./store";

const subjectKind = params.select({
  label: l10n("grants.subject", "Authorized task"),
  options: [
    {
      value: "human",
      label: "My dashboard actions",
      localizedLabel: l10n("grants.subjectHuman", "My dashboard actions"),
    },
    {
      value: "session-request",
      label: "Specific session request",
      localizedLabel: l10n("grants.subjectSessionRequest", "Specific session request"),
    },
    {
      value: "automation",
      label: "Specific automation run",
      localizedLabel: l10n("grants.subjectAutomation", "Specific automation run"),
    },
  ],
  required: true,
});

export const issueGrantParams = {
  destination: params.text({ required: true, label: l10n("destinations.alias", "Destination alias") }),
  kind: subjectKind,
  sessionId: params.text({ label: l10n("grants.session", "Session ID") }),
  requestId: params.text({ label: l10n("grants.request", "Session request ID") }),
  runId: params.text({ label: l10n("grants.run", "Automation run ID") }),
  commandRef: params.text({ label: l10n("grants.command", "Automation command reference") }),
  minutes: params.number({ required: true, label: l10n("grants.minutes", "Expires after (minutes)") }),
  maxDeliveries: params.number({ required: true, label: l10n("grants.quota", "Maximum deliveries") }),
};

const validId = (id: string | undefined): id is string => !!id && /^[a-zA-Z0-9._:-]{1,160}$/.test(id);

const issueGrant = defineCommand({
  id: "grants-issue",
  palette: [{ group: "Slack" }],
  requiresOwnerConfirmation: true,
  title: l10n("grants.issue", "Authorize Slack deliveries"),
  cli: { path: ["grants", "issue"] },
  params: issueGrantParams,
  async run(ctx, { destination, kind, sessionId, requestId, runId, commandRef, minutes, maxDeliveries }) {
    const authority = requireTaskAuthority(ctx);
    const principalId = ownerPrincipal(authority);
    const { deviceId } = authority;
    if ((await ctx.account.projectSyncStatus()).state !== "local") {
      throw channelError("access_denied", "Issue Slack grants on the assigned device in this local project.");
    }
    let subject: GrantSubject;
    if (kind === "human") {
      subject = { kind, principalId };
    } else if (kind === "session-request" && validId(sessionId) && validId(requestId)) {
      subject = { kind, deviceId, sessionId, requestId };
    } else if (kind === "automation" && validId(runId) && validId(commandRef)) {
      // The automation catalog is extension-scoped. Like a session grant, this is only usable
      // when the host verifies the exact task, command, device and project at delivery.
      subject = { kind, deviceId, runId, commandRef };
    } else {
      throw channelError("invalid_grant", "Enter the exact session and request IDs or the automation run and command.");
    }
    const now = Date.now();
    const grant = await issueOutboundGrant(
      ctx.storage,
      authority,
      {
        destination,
        subject,
        expiresAt: now + minutes * 60_000,
        maxDeliveries,
      },
      now,
    );
    await ctx.events.emit(channelsChanged, { section: "grants" });
    return { id: grant.id, destination, expiresAt: grant.expiresAt, maxDeliveries };
  },
});

const revokeGrant = defineCommand({
  id: "grants-revoke",
  palette: [{ group: "Slack" }],
  requiresOwnerConfirmation: true,
  title: l10n("grants.revoke", "Revoke Slack authorization"),
  cli: { path: ["grants", "revoke"] },
  params: { rowId: params.text({ required: true, label: l10n("send.grant", "Authorization grant ID") }) },
  async run(ctx, { rowId }) {
    const authority = requireTaskAuthority(ctx);
    await revokeOutboundGrant(ctx.storage, authority, rowId);
    await ctx.events.emit(channelsChanged, { section: "grants" });
  },
});

export const grantCommands = { issueGrant, revokeGrant };
