variable "support" {
  type = object({
    application_release      = optional(string)
    scheduling_policy_name   = optional(string)
    worker_namespace         = string
    workspace_runtime_secret = optional(string, "workspaces-runtime")
    monitoring = object({
      image            = string
      environment      = string
      relay_health_url = string
      workers = optional(object({
        observer_secret = string
        probe_secret    = string
      }))
    })
    edge = optional(object({
      host               = string
      preview_host       = string
      monitoring_host    = string
      tls_secret         = string
      preview_tls_secret = string
      monitor_tls_secret = string
      source_ranges      = list(string)
    }))
  })
  description = "Install the SQL proxy, Relay object store and monitoring. Set edge to also install the public HTTPS load balancer."
  default     = null
}

locals {
  support_chart = "${path.module}/support-chart"
}

resource "helm_release" "support" {
  count = var.support == null ? 0 : 1

  name             = "cloud-support"
  namespace        = var.name
  chart            = local.support_chart
  create_namespace = true
  take_ownership   = true
  timeout          = 300
  values = [yamlencode({
    chartDigest = sha256(jsonencode({
      for file in fileset(local.support_chart, "**") :
      file => filesha256("${local.support_chart}/${file}")
    }))
    applicationRelease     = coalesce(var.support.application_release, try(var.release.name, null), "prompt-studio-cloud")
    schedulingPolicyName   = coalesce(var.support.scheduling_policy_name, "${var.name}-service-scheduling")
    workerNamespace        = var.support.worker_namespace
    workspaceRuntimeSecret = var.support.workspace_runtime_secret
    systemPool = {
      name  = var.system_pool.name
      label = var.system_pool.label
    }
    workspacePoolName = var.workspace_pool.name
    database = {
      proxyServiceAccount = google_service_account.sql_proxy.email
      connectionName      = try(var.sql_restore.switch_proxy, false) ? var.sql_restore.connection_name : google_sql_database_instance.cloud.connection_name
    }
    monitoring = {
      image          = var.support.monitoring.image
      environment    = var.support.monitoring.environment
      relayHealthUrl = var.support.monitoring.relay_health_url
      workers = var.support.monitoring.workers == null ? null : {
        observerSecret = var.support.monitoring.workers.observer_secret
        probeSecret    = var.support.monitoring.workers.probe_secret
      }
    }
    edge = {
      enabled          = var.support.edge != null
      address          = google_compute_address.edge.address
      host             = try(var.support.edge.host, "")
      previewHost      = try(var.support.edge.preview_host, "")
      monitoringHost   = try(var.support.edge.monitoring_host, "")
      tlsSecret        = try(var.support.edge.tls_secret, "")
      previewTlsSecret = try(var.support.edge.preview_tls_secret, "")
      monitorTlsSecret = try(var.support.edge.monitor_tls_secret, "")
      sourceRanges     = try(var.support.edge.source_ranges, [])
    }
  })]

  depends_on = [
    module.workspace_pool,
    google_project_iam_member.sql_proxy,
    google_project_iam_member.sql_restore,
    google_service_account_iam_member.sql_workload,
  ]

  lifecycle {
    precondition {
      condition     = var.release == null ? true : var.release.namespace == var.name
      error_message = "The GKE support chart and application release must use the same namespace."
    }
    precondition {
      condition     = var.release == null || var.support.application_release == null ? true : var.support.application_release == var.release.name
      error_message = "The GKE support chart and application release must use the same application release name."
    }
  }
}
