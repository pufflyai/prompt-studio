terraform {
  required_version = ">= 1.10, < 2.0"

  required_providers {
    digitalocean = { source = "digitalocean/digitalocean" }
    helm         = { source = "hashicorp/helm" }
  }
}

variable "platform" {
  type = object({
    name                = string
    region              = optional(string, "ams3")
    kubernetes_version  = string
    vpc_id              = string
    operator_cidrs      = set(string)
    workspace_min_nodes = optional(number, 1)
    workspace_node_size = optional(string, "s-2vcpu-4gb")
  })
}

variable "release" {
  type = object({
    name            = string
    namespace       = string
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

provider "digitalocean" {}

# The Helm provider reads KUBE_CONFIG_PATH after the platform exists.
provider "helm" {}

module "cloud" {
  source = "../../modules/digitalocean"

  name                = var.platform.name
  region              = var.platform.region
  kubernetes_version  = var.platform.kubernetes_version
  vpc_id              = var.platform.vpc_id
  operator_cidrs      = var.platform.operator_cidrs
  workspace_min_nodes = var.platform.workspace_min_nodes
  workspace_node_size = var.platform.workspace_node_size

  release = var.release == null ? null : {
    name            = var.release.name
    namespace       = var.release.namespace
    chart           = var.release.chart
    values          = [for path in var.release.values_files : file(path)]
    source_revision = var.release.source_revision
    workspace_jobs = var.release.workspace_jobs == null ? null : merge(var.release.workspace_jobs, {
      projects = [for p in var.release.workspace_jobs.projects : merge(p, { profile = file(p.profile_file) })]
    })
  }
}

output "cluster_id" {
  value = module.cloud.cluster_id
}
