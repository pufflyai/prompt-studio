terraform {
  required_providers {
    helm = {
      source  = "hashicorp/helm"
      version = ">= 3.1, < 4.0"
    }
  }
}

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
  description = "Pinned chart archive and the ordered, non-secret Helm values document contents."
}

resource "helm_release" "cloud" {
  name      = var.release.name
  namespace = var.release.namespace
  chart     = var.release.chart
  values = concat(
    var.release.values,
    local.job_values,
    var.release.source_revision == null ? [] : [yamlencode({
      sourceRevision = var.release.source_revision
    })],
  )

  create_namespace = true
  atomic           = true
  lifecycle {
    precondition {
      condition = (!local.launch && local.settings == null) || (
        length(local.jobs) > 0 && length(local.gateway) == 1 && length(local.admission) == 1 &&
        can(regex("^[^ @]+@sha256:[0-9a-f]{64}$", local.gateway_image)) &&
        length(local.views) == 1 && try(local.views[0] == local.settings.preview_origin && trimspace(local.settings.storage_secret) != "", false)
      )
      error_message = "Enabling workspace launches requires workspace_jobs with project test and preview templates, a matching gateway principal, a workspace-admission sidecar, pinned workspaces image, transfer storage and matching POCKETCODER_PUBLIC_VIEWS."
    }
    precondition {
      condition     = local.settings == null || local.external_templates == null || local.external_templates == ""
      error_message = "Project jobs require chart-managed templates. Move external templates into pocketcoder.templates.files and remove pocketcoder.templates.configMap."
    }
    precondition {
      condition     = alltrue([for p in local.gateway : length(distinct(concat(p.templates, keys(local.jobs)))) <= 100])
      error_message = "The workspace gateway can have at most 100 distinct template grants."
    }
    precondition {
      condition = alltrue([for job in local.jobs :
        can(regex("^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$", job.name)) && can(regex("^[^ @]+@sha256:[0-9a-f]{64}$", job.image)) &&
        can(regex("^[0-9]+([.][0-9]+)?m?$", job.cpu)) && can(regex("^[1-9][0-9]*(Mi|Gi)$", job.memory)) &&
        job.minutes == floor(job.minutes) && job.cents == floor(job.cents) &&
        job.minutes >= 130 && job.minutes <= 1440 && job.cents >= 1 && job.cents <= 20000 &&
        job.disk >= 1 && job.disk == floor(job.disk) &&
        (job.kind != "preview" || (job.port >= 1024 && !contains([3284, 5900, 5901, 6080, 9222, 9229], job.port))) && job.port < 65536 && job.port == floor(job.port) &&
        job.command == tostring(job.command) && length(trimspace(job.command)) > 0 && length(job.command) <= 4096 &&
        !contains([for t in local.base_templates : try(t.metadata.name, "")], job.name) && !contains(keys(local.base_templates), "${job.name}.json")
      ])
      error_message = "Project jobs need distinct names, pinned images, valid commands, ports, storage and reservations covering launch, two hours and cleanup."
    }
  }
  cleanup_on_fail = true
  timeout         = 900
}
