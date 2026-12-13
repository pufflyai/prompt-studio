data "google_project" "current" {
  project_id = var.project_id
}

locals {
  network_id   = "projects/${var.project_id}/global/networks/${var.network_name}"
  cluster_name = try(google_container_cluster.cloud[0].name, var.cluster_name)
}

module "system_pool" {
  source = "./node-pool"

  cluster_name         = local.cluster_name
  cluster_location     = var.cluster_location
  node_zone            = var.node_zone
  node_service_account = var.node_service_account
  settings = merge(var.system_pool, {
    min_nodes = var.new_cluster == null ? 0 : 1
    max_nodes = 1
    sandbox   = false
    tainted   = var.new_cluster == null
  })
}

module "workspace_pool" {
  source = "./node-pool"

  cluster_name         = local.cluster_name
  cluster_location     = var.cluster_location
  node_zone            = var.node_zone
  node_service_account = var.node_service_account
  settings = merge(var.workspace_pool, {
    min_nodes = 0
    sandbox   = true
    tainted   = true
  })

  depends_on = [module.system_pool]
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
