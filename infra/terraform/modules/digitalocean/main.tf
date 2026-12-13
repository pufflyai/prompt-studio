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
  size       = "s-2vcpu-4gb"
  auto_scale = true
  min_nodes  = var.workspace_min_nodes
  max_nodes  = 12
  labels     = { "pstdio.cloud/pool" = "workspace" }

  taint {
    key    = "pstdio.cloud/pool"
    value  = "workspace"
    effect = "NoSchedule"
  }
}

output "cluster_id" {
  value = digitalocean_kubernetes_cluster.cloud.id
}
