import type { WebviewClient } from "@pstdio/sdk/extensions";
import type { commands as relayCommands } from "./relay/commands";
import type { monitoringCommands } from "./workspace-monitoring-commands";

export type MonitoringCommands = typeof monitoringCommands & Pick<typeof relayCommands, "relay.history">;
export type MonitoringClient = WebviewClient<MonitoringCommands>;
export type MonitoringSummary = Awaited<ReturnType<MonitoringClient["commands"]["deployed.monitoring-summary"]>>;
export type NodeMonitoring = Awaited<ReturnType<MonitoringClient["commands"]["deployed.monitoring-active-nodes"]>>;
export type ComputeCostMonitoring = Awaited<
  ReturnType<MonitoringClient["commands"]["deployed.monitoring-compute-cost"]>
>;
export type DeploymentCounts = Awaited<ReturnType<MonitoringClient["commands"]["deployed.monitoring-counts"]>>;
export type MonitoringDetail = Awaited<ReturnType<MonitoringClient["commands"]["deployed.monitoring-workspace"]>>;
