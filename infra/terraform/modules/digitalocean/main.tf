resource "digitalocean_kubernetes_cluster" "cloud" {
  name                             = var.name
  region                           = var.region
  version                          = var.kubernetes_version
  vpc_uuid                         = var.vpc_id
  ha                               = false
  auto_upgrade                     = false
  surge_upgrade                    = false
  registry_integration             = false
  kubeconfig_expire_seconds        = 1800
  destroy_all_associated_resources = false

  control_plane_firewall {
    enabled           = true
    allowed_addresses = var.operator_cidrs
  }

  node_pool {
    name       = "system"
    size       = "s-2vcpu-4gb"
    node_count = 1
    labels     = { "pstdio.cloud/pool" = "system" }
  }
}

resource "digitalocean_kubernetes_node_pool" "workspaces" {
  cluster_id = digitalocean_kubernetes_cluster.cloud.id
  name       = "workspaces"
  size       = var.workspace_node_size
  auto_scale = true
  min_nodes  = var.workspace_min_nodes
  max_nodes  = 12
  labels     = { "pstdio.cloud/pool" = "workspace" }

  lifecycle {
    precondition {
      condition = var.workspace_node_size != "s-2vcpu-4gb" || alltrue(flatten([
        for p in try(var.release.workspace_jobs.projects, []) : [
          for kind in ["tests", "preview"] : try(
            tonumber(trimsuffix(jsondecode(p.profile)[kind].cpu, "m")) < (endswith(jsondecode(p.profile)[kind].cpu, "m") ? 2000 : 2) &&
            parseint(regex("^[0-9]+", jsondecode(p.profile)[kind].memory), 10) < (endswith(jsondecode(p.profile)[kind].memory, "Gi") ? 4 : 4096),
            false
          )
        ]
      ]))
      error_message = "The workspace profile cannot fit on a default DigitalOcean worker. Select a larger workspace_node_size with room for system overhead and review the reservation cost."
    }
  }

  taint {
    key    = "pstdio.cloud/pool"
    value  = "workspace"
    effect = "NoSchedule"
  }
}

output "cluster_id" {
  value = digitalocean_kubernetes_cluster.cloud.id
}
