variable "release" {
  type = object({
    name            = string
    namespace       = string
    chart           = string
    values          = list(string)
    source_revision = optional(string)
    workspace_jobs = optional(object({
      principal      = string
      storage_secret = string
      preview_origin = string
      projects       = list(object({ profile = string, image = string, reservation_cents = number, reservation_minutes = number }))
    }))
  })
  description = "Install the Prompt Studio application after supplying cluster credentials and runtime Secrets."
  default     = null
}

module "cloud_release" {
  source = "../cloud-release"
  count  = var.release == null ? 0 : 1

  release    = var.release
  depends_on = [digitalocean_kubernetes_node_pool.workspaces]
}
