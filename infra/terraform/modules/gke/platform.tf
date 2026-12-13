data "google_project" "current" {
  project_id = var.project_id
}

locals {
  network_id = "projects/${var.project_id}/global/networks/${var.network_name}"
  pools = {
    (var.system_pool.name) = merge(var.system_pool, {
      min_nodes = var.new_cluster == null ? 0 : 1
      max_nodes = 1
      sandbox   = false
      tainted   = var.new_cluster == null
    })
    (var.workspace_pool.name) = merge(var.workspace_pool, {
      min_nodes = 0
      sandbox   = true
      tainted   = true
    })
  }
}

resource "google_container_node_pool" "cloud" {
  for_each = local.pools

  name               = each.key
  location           = var.cluster_location
  cluster            = try(google_container_cluster.cloud[0].name, var.cluster_name)
  node_locations     = [var.node_zone]
  initial_node_count = each.value.min_nodes
  max_pods_per_node  = 110

  autoscaling {
    total_min_node_count = each.value.min_nodes
    total_max_node_count = each.value.max_nodes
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
    machine_type    = each.value.machine_type
    disk_size_gb    = each.value.disk_size_gb
    disk_type       = "pd-balanced"
    image_type      = "COS_CONTAINERD"
    service_account = var.node_service_account
    oauth_scopes    = ["https://www.googleapis.com/auth/cloud-platform"]
    labels          = { "pstdio.cloud/pool" = each.value.label }
    metadata        = { disable-legacy-endpoints = "true" }

    # A new cluster needs an untainted node for cluster services such as DNS.
    dynamic "taint" {
      for_each = each.value.tainted ? [each.value.label] : []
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
      for_each = each.value.sandbox ? [true] : []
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

resource "google_compute_address" "edge" {
  name         = "${var.name}-edge"
  address_type = "EXTERNAL"
  network_tier = "PREMIUM"

  lifecycle {
    prevent_destroy = true
  }
}

resource "google_artifact_registry_repository" "cloud" {
  location      = var.region
  repository_id = var.name
  description   = "Prompt Studio Cloud Kubernetes release images"
  format        = "DOCKER"

  lifecycle {
    prevent_destroy = true
  }
}

resource "google_artifact_registry_repository_iam_member" "node_pull" {
  location   = google_artifact_registry_repository.cloud.location
  repository = google_artifact_registry_repository.cloud.name
  role       = "roles/artifactregistry.reader"
  member     = "serviceAccount:${var.node_service_account}"
}
