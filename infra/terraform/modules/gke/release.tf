variable "release" {
  type = object({
    name            = string
    namespace       = string
    chart           = string
    values          = list(string)
    source_revision = optional(string)
    workspace_jobs = optional(object({
      principal           = string
      storage_secret      = string
      preview_origin      = string
      image               = string
      max_cpu             = number
      max_memory_gib      = number
      max_disk_gib        = number
      reservation_minutes = number
      reservation_cents   = number
    }))
  })
  description = "Install the Prompt Studio application after supplying cluster credentials and runtime Secrets."
  default     = null
}

module "cloud_release" {
  source = "../cloud-release"
  count  = var.release == null ? 0 : 1

  release = var.release == null ? null : merge(var.release, {
    values = concat(var.release.values, var.support == null ? [] : [yamlencode({ manager = { metricsEnabled = true } })])
  })
  depends_on = [module.workspace_pool, google_sql_database.service, helm_release.support]
}
