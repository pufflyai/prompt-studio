# Relay monitoring

Alloy collects telemetry from Relay and Account Manager. The authenticated query gateway exposes metrics, logs and alerts for operators. Existing Grafana dashboards can use the same compatible backends.

Use the [setup and operations guide](../../documentation/guides/development/0022-relay-monitoring.md) for collector reuse, provisioning, credentials, retention, canaries, rollout and incident response. The reference stack is optional when compatible backends already exist. Nothing here applies infrastructure or creates paid resources automatically.

## Responding to alerts

- **RelayCheckFailed:** inspect the failing check and its observation time through the query gateway. HTTP success does not establish encrypted sync, blobs or live delivery. Compare service failure codes and recent deployments before changing anything.
- **RelayObservationMissing:** check collector readiness, write credentials, observer permissions and the canary budget. An unknown observation must not be interpreted as success.
- **RelayCapacityWarning:** inspect the configured account alias and cleanup backlog. Restore headroom through the normal owner workflow.
- **MonitoringDataLoss:** inspect disk headroom, retention, ingestion rejections and rule failures. Restore collection before using affected intervals as availability evidence.
- **External watchdog missed:** check the monitoring VM and ingestion path from outside the host. The watchdog receiver must remain outside its failure domain.

Keep credentials, private addresses, account identifiers and incident evidence out of public issues and pull requests.

### Connect Cloud Control

Set `MONITORING_DEPLOYMENT_ID` and `MONITORING_MANAGER_ORIGIN` when running `configure.ts`. Use the deployment's ID and exact Accounts API base including its path, such as `https://base.prompt.studio/accounts`. Rerun configuration and restart the query gateway to update an existing installation. This keeps its current reader and ingestion tokens.

Verify that authenticated `GET /health` returns the configured `deployment.id` and `deployment.managerOrigin`. Enable [signed-in Cloud monitoring](../helm/README.md#signed-in-cloud-monitoring) on the deployment's Workspaces gateway. In Cloud Control, select the deployment and sign in with an approved operator account.

Cloud Control reads the `pstdio_manager_user_accounts` and `pstdio_psx_available_extensions` gauges through the authenticated reader. Account Manager publishes only the aggregate on its private metrics listener. PSX publishes the count of distinct extensions in its public stable catalog at `/api/catalog/metrics`. The reference Alloy and GKE monitoring configurations scrape both sources. For other collectors, attach the same environment label as the monitoring gateway.
