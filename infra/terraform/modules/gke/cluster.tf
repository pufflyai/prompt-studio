variable "new_cluster" {
  type = object({
    subnetwork         = string
    service_range_name = string
  })
  description = "Create a Standard cluster in an existing subnet with pods and services secondary ranges. Leave null to use an existing cluster."
  default     = null
}

resource "google_container_cluster" "cloud" {
  count = var.new_cluster == null ? 0 : 1

  name                     = var.cluster_name
  location                 = var.cluster_location
  network                  = local.network_id
  subnetwork               = var.new_cluster.subnetwork
  initial_node_count       = 1
  remove_default_node_pool = true
  deletion_protection      = true
  datapath_provider        = "ADVANCED_DATAPATH"

  node_config {
    service_account = var.node_service_account
    oauth_scopes    = ["https://www.googleapis.com/auth/cloud-platform"]
  }

  ip_allocation_policy {
    cluster_secondary_range_name  = "pods"
    services_secondary_range_name = var.new_cluster.service_range_name
  }

  private_cluster_config {
    enable_private_nodes = true
  }

  workload_identity_config {
    workload_pool = "${var.project_id}.svc.id.goog"
  }

  control_plane_endpoints_config {
    dns_endpoint_config {
      allow_external_traffic = true
    }

    ip_endpoints_config {
      enabled = false
    }
  }

  gateway_api_config {
    channel = "CHANNEL_STANDARD"
  }

  release_channel {
    channel = "REGULAR"
  }
}
