import type { WebviewClient } from "@pstdio/sdk/extensions";
import type { monitoringCommands } from "./workspace-monitoring-commands";

export type MonitoringClient = WebviewClient<typeof monitoringCommands>;
export type MonitoringSummary = Awaited<ReturnType<MonitoringClient["commands"]["deployed.monitoring-summary"]>>;
export type NodeMonitoring = Awaited<ReturnType<MonitoringClient["commands"]["deployed.monitoring-active-nodes"]>>;
export type DeploymentCounts = Awaited<ReturnType<MonitoringClient["commands"]["deployed.monitoring-counts"]>>;
export type MonitoringDetail = Awaited<ReturnType<MonitoringClient["commands"]["deployed.monitoring-workspace"]>>;
