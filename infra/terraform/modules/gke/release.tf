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
  depends_on = [module.workspace_pool, google_sql_database.service, helm_release.support]
}
