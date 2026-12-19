// Query text is owned here. Command callers can select IDs, never supply PromQL, LogQL or an address.
export const expressions = (environment: string, bin: number): Record<string, string> => {
  const env = `{environment="${environment}"}`;
  const fresh = (name: string, age: number, extra = "") =>
    `${name}{environment="${environment}"${extra}} and on(environment${extra ? ",account" : ""}) (time() - pstdio_relay_${extra ? "account" : "provider"}_observed_timestamp_seconds${env} < ${age})`;
  const probeDuration = (check: "live" | "sync" | "blobs", age: number) => {
    const series = `{environment="${environment}",check="${check}"}`;
    // A skipped probe reports -1 without changing its previous duration or timestamp.
    return `(pstdio_relay_probe_duration_seconds${series} and on(environment,check) (time() - pstdio_relay_check_observed_timestamp_seconds${series} < ${age}) and on(environment,check) (pstdio_relay_check_success${series} >= 0)) * 1000`;
  };
  const configuredAccounts = `pstdio_relay_account_quota_bytes${env}`;
  const observedAccounts = `(pstdio_relay_account_observation_success${env} == 1) and on(environment,account) (time() - pstdio_relay_account_observed_timestamp_seconds${env} < 1800) and on(environment,account) ${configuredAccounts}`;
  const accountTotal = (metric: string, group: string) => {
    const rows = `${metric}${env} and on(environment,account) (${observedAccounts})`;
    // Omit totals when a configured account is missing from this observation.
    return `(sum by(${group}) (${rows}) and on(${group}) (count by(${group}) (${rows}) == on(environment) group_left count by(environment) (${configuredAccounts})))`;
  };
  const instanceLabels =
    "label_node_kubernetes_io_instance_type,label_topology_kubernetes_io_region,label_cloud_google_com_gke_spot,label_cloud_google_com_gke_preemptible,label_cloud_google_com_gke_provisioning";
  const gkeNodes = `pstdio_gke_node_labels${env}`;
  return {
    counts: `{environment="${environment}",__name__=~"pstdio_psx_available_extensions|pstdio_manager_user_accounts"}`,
    nodes: `sum(max by(node) (kube_node_status_condition{environment="${environment}",condition="Ready",status="true"}))`,
    "gke-instances": `count by(${instanceLabels})(max by(node,${instanceLabels})(${gkeNodes} and (time() - timestamp(${gkeNodes}) < 90)))`,
    latency: `max_over_time(pstdio_relay:latency_quantile_seconds${env}[${bin}s]) * 1000`,
    errors: `sum by (status) (increase(pstdio_relay_http_requests_total{environment="${environment}",operation!="health",status=~"4..|5.."}[${bin}s]))`,
    storage: `${accountTotal("pstdio_relay_storage_bytes", "environment,kind")} / 1073741824`,
    cpu: `max(rate(pstdio_relay_process_cpu_seconds_total${env}[5m]) and on(environment) (time() - pstdio_relay_observation_timestamp_seconds${env} < 120)) * 100`,
    memory: `max(pstdio_relay_process_resident_memory_bytes${env} and on(environment) (time() - pstdio_relay_observation_timestamp_seconds${env} < 120)) / 1048576`,
    resources: `(${fresh("pstdio_relay_resource_percent", 1800)}) and on(environment) (pstdio_relay_provider_collection_success${env} == 1)`,
    cleanup: `${accountTotal("pstdio_relay_cleanup_eligible_bytes", "environment")} / 1048576`,
    live: probeDuration("live", 600),
    capacity: `((100 * pstdio_relay_account_storage_bytes${env} / ${configuredAccounts}) and on(environment,account) (${observedAccounts})) or label_replace((pstdio_relay_probe_budget_used_percent${env} and on(environment) (pstdio_relay_probe_budget_observation_success${env} == 1) and on(environment) (time() - pstdio_relay_prober_heartbeat_timestamp_seconds${env} < 600)), "account", "probe-budget", "", "")`,
    sync: probeDuration("sync", 600),
    blobs: probeDuration("blobs", 1200),
    tls: `((probe_ssl_earliest_cert_expiry${env} - time()) / 86400) and on(environment) (probe_success${env} == 1)`,
    deployments: `max by(release)(pstdio_relay_build_info${env} and on(environment) (time() - pstdio_relay_observation_timestamp_seconds${env} < 120))`,
    ingestion: `time() - pstdio_relay:source_observed_timestamp_seconds${env}`,
    health: `max_over_time(pstdio_relay:check_severity${env}[${bin}s])`,
    status: `pstdio_relay:check_state${env}`,
    observed: `pstdio_relay:check_observed_timestamp_seconds${env}`,
  };
};
