terraform {
  required_version = ">= 1.10, < 2.0"

  required_providers {
    google = { source = "hashicorp/google" }
    helm   = { source = "hashicorp/helm" }
  }
}

variable "platform" {
  type = object({
    project_id           = string
    region               = string
    name                 = optional(string, "pstdio-cloud")
    cluster_location     = string
    cluster_name         = string
    node_zone            = string
    network_name         = string
    node_service_account = string
    sql_address          = string
    sql_zone             = string
    new_cluster = optional(object({
      subnetwork         = string
      service_range_name = string
    }))
  })
}

variable "release" {
  type = object({
    name            = string
    chart           = string
    values_files    = list(string)
    source_revision = string
    workspace_jobs = optional(object({
      principal      = string
      storage_secret = string
      preview_origin = string
      projects       = list(object({ profile_file = string, image = string, reservation_cents = number, reservation_minutes = number }))
    }))
  })
  default = null
}

variable "support" {
  description = "Optional SQL proxy, object storage, monitoring and edge inputs documented by the GKE module."
  type        = any
  default     = null
}

provider "google" {
  project = var.platform.project_id
  region  = var.platform.region
}

# The Helm provider reads KUBE_CONFIG_PATH after the platform exists.
provider "helm" {}

module "cloud" {
  source = "../../modules/gke"

  project_id           = var.platform.project_id
  region               = var.platform.region
  name                 = var.platform.name
  cluster_location     = var.platform.cluster_location
  cluster_name         = var.platform.cluster_name
  node_zone            = var.platform.node_zone
  network_name         = var.platform.network_name
  node_service_account = var.platform.node_service_account
  sql_address          = var.platform.sql_address
  sql_zone             = var.platform.sql_zone
  new_cluster          = var.platform.new_cluster

  release = var.release == null ? null : {
    name            = var.release.name
    namespace       = var.platform.name
    chart           = var.release.chart
    values          = [for path in var.release.values_files : file(path)]
    source_revision = var.release.source_revision
    workspace_jobs = var.release.workspace_jobs == null ? null : merge(var.release.workspace_jobs, {
      projects = [for p in var.release.workspace_jobs.projects : merge(p, { profile = file(p.profile_file) })]
    })
  }

  support = var.support
}

output "edge_address" {
  value = module.cloud.edge_address
}

output "sql_connection_name" {
  value = module.cloud.sql_connection_name
}
