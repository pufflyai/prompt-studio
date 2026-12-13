terraform {
  required_providers {
    google = { source = "hashicorp/google" }
  }
}

variable "cluster_name" { type = string }
variable "cluster_location" { type = string }
variable "node_zone" { type = string }
variable "node_service_account" { type = string }

variable "settings" {
  type = object({
    name         = string
    label        = string
    machine_type = string
    disk_size_gb = number
    min_nodes    = number
    max_nodes    = number
    sandbox      = bool
    tainted      = bool
  })
}

resource "google_container_node_pool" "cloud" {
  name               = var.settings.name
  location           = var.cluster_location
  cluster            = var.cluster_name
  node_locations     = [var.node_zone]
  initial_node_count = var.settings.min_nodes
  max_pods_per_node  = 110

  autoscaling {
    total_min_node_count = var.settings.min_nodes
    total_max_node_count = var.settings.max_nodes
    location_policy      = "BALANCED"
  }

  management {
    auto_repair  = true
    auto_upgrade = true
  }

  upgrade_settings {
    strategy        = "SURGE"
    max_surge       = 0
    max_unavailable = 1
  }

  network_config {
    enable_private_nodes = true
    pod_range            = "pods"
  }

  node_config {
    machine_type    = var.settings.machine_type
    disk_size_gb    = var.settings.disk_size_gb
    disk_type       = "pd-balanced"
    image_type      = "COS_CONTAINERD"
    service_account = var.node_service_account
    oauth_scopes    = ["https://www.googleapis.com/auth/cloud-platform"]
    labels          = { "pstdio.cloud/pool" = var.settings.label }
    metadata        = { disable-legacy-endpoints = "true" }

    # A new cluster needs an untainted node for cluster services such as DNS.
    dynamic "taint" {
      for_each = var.settings.tainted ? [var.settings.label] : []
      content {
        key    = "pstdio.cloud/pool"
        value  = taint.value
        effect = "NO_SCHEDULE"
      }
    }

    workload_metadata_config {
      mode = "GKE_METADATA"
    }

    shielded_instance_config {
      enable_secure_boot          = true
      enable_integrity_monitoring = true
    }

    dynamic "sandbox_config" {
      for_each = var.settings.sandbox ? [true] : []
      content {
        type = "GVISOR"
      }
    }
  }

  lifecycle {
    prevent_destroy = true
    # GKE reports existing API-created taints in effective_taints, outside the provider-owned set.
    ignore_changes = [node_config[0].taint]
  }
}

output "scheduling" {
  value = {
    initial_size = google_container_node_pool.cloud.initial_node_count
    autoscaling  = google_container_node_pool.cloud.autoscaling[0]
    taints       = google_container_node_pool.cloud.node_config[0].taint
    sandbox      = google_container_node_pool.cloud.node_config[0].sandbox_config
  }
}
