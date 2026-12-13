variable "support" {
  type = object({
    worker_namespace = string
    monitoring = object({
      image            = string
      environment      = string
      relay_health_url = string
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
    applicationRelease = try(var.release.name, "")
    workerNamespace    = var.support.worker_namespace
    systemPool = {
      name  = var.system_pool.name
      label = var.system_pool.label
    }
    database = {
      proxyServiceAccount = google_service_account.sql_proxy.email
      connectionName      = google_sql_database_instance.cloud.connection_name
    }
    monitoring = {
      image          = var.support.monitoring.image
      environment    = var.support.monitoring.environment
      relayHealthUrl = var.support.monitoring.relay_health_url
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
    google_container_node_pool.cloud,
    google_service_account_iam_member.sql_workload,
  ]

  lifecycle {
    precondition {
      condition     = try(var.release.namespace == var.name, false)
      error_message = "The GKE support chart and application release must use the same namespace."
    }
  }
}
